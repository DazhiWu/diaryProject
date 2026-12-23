import { afterEach, describe, expect, it, vi } from 'vitest'
import OpenAI from 'openai'

import {
  isRetryableModelScopeRequestError,
  MODELSCOPE_KNOWLEDGE_ANSWER_TIMEOUT_MS,
  ModelScopeConfigurationError,
  ModelScopeUnreadableHttpResponseError,
  ModelScopeModelsExhaustedError,
  normalizeModelScopeSdkError,
  parseModelScopeChatModels,
  runModelScopeChatFallback,
  safeModelScopeErrorMetadata,
} from '@/lib/server/modelScopeClient'
import { HttpError } from '@/lib/server/session'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ModelScope model configuration', () => {
  it('allows grounded answers to outlast variable cross-region latency', () => {
    expect(MODELSCOPE_KNOWLEDGE_ANSWER_TIMEOUT_MS).toBe(75_000)
  })

  it('preserves the configured model order while trimming empty entries', () => {
    expect(parseModelScopeChatModels(' first/model, ,second/model,first/model ')).toEqual([
      'first/model',
      'second/model',
      'first/model',
    ])
  })

  it('stops before quota reservation when the configured model list is empty', async () => {
    const reserveQuota = vi.fn()

    await expect(runModelScopeChatFallback(
      { operation: 'test', attempt: vi.fn() },
      { loadModels: async () => [], reserveQuota },
    )).rejects.toBeInstanceOf(ModelScopeConfigurationError)
    expect(reserveQuota).not.toHaveBeenCalled()
  })
})

describe('ModelScope retryable request errors', () => {
  it.each([
    [{ status: 404 }],
    [{ status: 408 }],
    [{ status: 410 }],
    [{ status: 425 }],
    [{ response: { status: 429 } }],
    [{ status: 503 }],
    [{ name: 'TimeoutError' }],
    [{ name: 'AbortError' }],
    [{ name: 'APIConnectionTimeoutError' }],
    [{ name: 'APIConnectionError' }],
    [new OpenAI.APIUserAbortError()],
    [{ code: 'ENOTFOUND' }],
    [{ code: 'ECONNREFUSED' }],
    [{ code: 'ECONNRESET' }],
    [{ code: 'ETIMEDOUT' }],
    [{ code: 'EAI_AGAIN' }],
  ])('classifies an upstream request failure as retryable: %j', (error) => {
    expect(isRetryableModelScopeRequestError(error)).toBe(true)
  })

  it('reports the concrete SDK error type when its public name is only Error', () => {
    expect(safeModelScopeErrorMetadata(new OpenAI.APIUserAbortError())).toMatchObject({
      name: 'APIUserAbortError',
    })
  })

  it.each([
    [new (class d extends OpenAI.APIUserAbortError {})(), 'APIUserAbortError'],
    [new (class d extends OpenAI.APIConnectionTimeoutError {})(), 'APIConnectionTimeoutError'],
    [new (class d extends OpenAI.APIConnectionError {})({ cause: new Error('private connection failure') }), 'APIConnectionError'],
  ])('classifies SDK instances independently of minified constructor names', (error, name) => {
    expect(safeModelScopeErrorMetadata(error)).toMatchObject({ name })
    expect(isRetryableModelScopeRequestError(error)).toBe(true)
  })

  it.each([
    [{ status: 400 }],
    [{ status: 400, message: 'Model parameter not found' }],
    [{ status: 400, message: 'Model does not support this parameter' }],
    [{ status: 403, message: 'Forbidden' }],
    [{ status: 403, code: 'invalid_api_key', message: 'Model unavailable' }],
    [{ status: 403, code: 'insufficient_quota', message: 'Model unavailable' }],
    [{ status: 401, message: 'Model unavailable' }],
    [{ status: 422, message: 'Model unavailable' }],
    [{ status: 401 }],
    [{ status: 401, code: 'model_access_denied' }],
    [{ status: 403 }],
    [{ status: 405 }],
    [{ status: 409 }],
    [{ status: 415 }],
    [{ status: 422 }],
    [{ status: 418 }],
  ])('keeps an ambiguous project/request HTTP failure terminal: %j', (error) => {
    expect(isRetryableModelScopeRequestError(error)).toBe(false)
  })

  it.each([
    [{ status: 400, code: 'model_not_found' }],
    [{ status: 400, code: 'ModelNotAvailable' }],
    [{ status: 400, message: 'The requested model is currently unavailable.' }],
    [{ status: 403, message: '该模型已经下线' }],
    [{ status: 403, error: { type: 'model_permission_denied' } }],
    [{ status: 400, message: 'The model `vendor/example` does not exist or you do not have access to it.' }],
    [{ status: 403, message: 'You do not have permission to use this model.' }],
    [{ status: 400, message: '模型 vendor/example 已停止服务' }],
    [{ status: 403, message: '您没有权限调用该模型' }],
    [{ status: 403, code: 'MODEL_ACCESS_DENIED' }],
    [{ status: 409, code: 'model_unavailable' }],
    [{ status: 422, code: 'model_not_supported' }],
  ])('switches on an explicit model-level provider error: %j', (error) => {
    expect(isRetryableModelScopeRequestError(error)).toBe(true)
  })

  it('keeps an ordinary response-validation error terminal', () => {
    expect(isRetryableModelScopeRequestError(new Error('invalid response'))).toBe(false)
  })

  it('keeps a local HTTP response-validation error terminal', () => {
    expect(isRetryableModelScopeRequestError(new HttpError(502, '模型返回结果格式错误'))).toBe(false)
  })

  it.each([
    new SyntaxError('private malformed response detail'),
    new TypeError('private aborted response-body detail'),
  ])('normalizes an unreadable SDK response into a retryable provider error', (error) => {
    const normalized = normalizeModelScopeSdkError(error)

    expect(normalized).toBeInstanceOf(ModelScopeUnreadableHttpResponseError)
    expect(safeModelScopeErrorMetadata(normalized)).toMatchObject({
      name: 'ModelScopeUnreadableHttpResponseError',
      code: 'UNREADABLE_HTTP_RESPONSE',
    })
    expect(isRetryableModelScopeRequestError(normalized)).toBe(true)
  })

  it('does not rewrite an ordinary application error at the SDK boundary', () => {
    const error = new Error('project bug')
    expect(normalizeModelScopeSdkError(error)).toBe(error)
  })
})

describe('ModelScope ordered fallback', () => {
  it('advances on model retirement and denied access without logging response text', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const reserveQuota = vi.fn().mockResolvedValue({})
    const attempt = vi.fn()
      .mockRejectedValueOnce(OpenAI.APIError.generate(400, { error: { message: '该模型已下架 private detail' } }, '', new Headers()))
      .mockRejectedValueOnce(OpenAI.APIError.generate(403, { error: { message: 'Access denied for model private detail' } }, '', new Headers()))
      .mockResolvedValueOnce('ok')
    await expect(runModelScopeChatFallback(
      { operation: 'analyze', attempt },
      { loadModels: async () => ['first', 'second', 'third'], reserveQuota },
    )).resolves.toBe('ok')
    expect(attempt.mock.calls.map(([model]) => model)).toEqual(['first', 'second', 'third'])
    expect(reserveQuota).toHaveBeenCalledTimes(3)
    expect(JSON.stringify(errors.mock.calls)).not.toContain('private detail')
  })

  it('reserves once per attempted model and returns the first successful result', async () => {
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const reserveQuota = vi.fn().mockResolvedValue({})
    const attempt = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('private upstream body'), { status: 503 }))
      .mockResolvedValueOnce('second result')

    await expect(runModelScopeChatFallback(
      { operation: 'test', attempt },
      {
        loadModels: async () => ['first/model', 'second/model', 'third/model'],
        reserveQuota,
      },
    )).resolves.toBe('second result')
    expect(attempt.mock.calls.map(([model]) => model)).toEqual(['first/model', 'second/model'])
    expect(reserveQuota).toHaveBeenCalledTimes(2)
    expect(consoleInfo).toHaveBeenCalledWith('[modelscope]', expect.objectContaining({
      operation: 'test', outcome: 'succeeded', model: 'second/model', elapsedMs: expect.any(Number),
    }))
    expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain('second result')
  })

  it('reports model attempts and safe retry transitions', async () => {
    const onAttempt = vi.fn()
    const onRetry = vi.fn()
    const attempt = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('private upstream body'), { status: 503 }))
      .mockResolvedValueOnce('done')

    await expect(runModelScopeChatFallback(
      { operation: 'test', attempt, onAttempt, onRetry },
      {
        loadModels: async () => ['first/model', 'second/model'],
        reserveQuota: vi.fn().mockResolvedValue({}),
      },
    )).resolves.toBe('done')
    expect(onAttempt.mock.calls.map(([details]) => details)).toEqual([
      { model: 'first/model', attempt: 1, totalAttempts: 2 },
      { model: 'second/model', attempt: 2, totalAttempts: 2 },
    ])
    expect(onRetry).toHaveBeenCalledWith({ completedAttempt: 1, totalAttempts: 2 })
  })

  it('does not switch models after an HTTP-successful response-validation error', async () => {
    const terminal = new Error('invalid response')
    const attempt = vi.fn().mockRejectedValue(terminal)
    const reserveQuota = vi.fn().mockResolvedValue({})

    await expect(runModelScopeChatFallback(
      { operation: 'test', attempt },
      { loadModels: async () => ['first/model', 'second/model'], reserveQuota },
    )).rejects.toBe(terminal)
    expect(attempt).toHaveBeenCalledOnce()
    expect(reserveQuota).toHaveBeenCalledOnce()
  })

  it('stops before an upstream attempt when quota reservation fails', async () => {
    const quotaError = new Error('quota stopped')
    const reserveQuota = vi.fn().mockRejectedValue(quotaError)
    const attempt = vi.fn()

    await expect(runModelScopeChatFallback(
      { operation: 'test', attempt },
      { loadModels: async () => ['first/model', 'second/model'], reserveQuota },
    )).rejects.toBe(quotaError)
    expect(reserveQuota).toHaveBeenCalledOnce()
    expect(attempt).not.toHaveBeenCalled()
  })

  it('reports exhaustion after every configured model has a retryable failure', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const attempt = vi.fn().mockRejectedValue(
      Object.assign(new Error('private upstream body'), { status: 503, code: 'provider_down' }),
    )

    await expect(runModelScopeChatFallback(
      { operation: 'test', attempt },
      {
        loadModels: async () => ['first/model', 'second/model'],
        reserveQuota: vi.fn().mockResolvedValue({}),
      },
    )).rejects.toBeInstanceOf(ModelScopeModelsExhaustedError)
    expect(attempt).toHaveBeenCalledTimes(2)

    const logged = JSON.stringify(consoleError.mock.calls)
    expect(logged).toContain('first/model')
    expect(logged).toContain('second/model')
    expect(logged).toContain('provider_down')
    expect(logged).not.toContain('private upstream body')
  })
})

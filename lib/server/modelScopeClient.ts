import 'server-only'

import OpenAI from 'openai'

import { getRuntimeEnvValue } from '@/lib/runtimeEnv'
import { reserveModelScopeApiCall } from '@/lib/server/modelScopeQuota'
import { HttpError } from '@/lib/server/session'

export const MODELSCOPE_BASE_URL = 'https://api-inference.modelscope.cn/v1'
export const MODELSCOPE_TIMEOUT_MS = 30_000
export const MODELSCOPE_KNOWLEDGE_ANSWER_TIMEOUT_MS = 75_000
export const MODELSCOPE_ALL_MODELS_FAILED_MESSAGE = '所有模型 API 调用失败'

export class ModelScopeConfigurationError extends Error {
  constructor(message = 'MODELSCOPE_CHAT_MODEL 未配置或没有有效模型') {
    super(message)
    this.name = 'ModelScopeConfigurationError'
  }
}

export class ModelScopeModelsExhaustedError extends Error {
  constructor() {
    super(MODELSCOPE_ALL_MODELS_FAILED_MESSAGE)
    this.name = 'ModelScopeModelsExhaustedError'
  }
}

export class ModelScopeRetryableResponseError extends Error {
  constructor(
    message: string,
    public readonly code: string,
  ) {
    super(message)
    this.name = 'ModelScopeRetryableResponseError'
  }
}

export class ModelScopeMissingChoicesError extends ModelScopeRetryableResponseError {
  constructor() {
    super('ModelScope successful response did not include choices', 'MISSING_CHOICES')
    this.name = 'ModelScopeMissingChoicesError'
  }
}

export class ModelScopeEmptyContentError extends ModelScopeRetryableResponseError {
  constructor() {
    super('ModelScope successful response did not include usable content', 'EMPTY_CONTENT')
    this.name = 'ModelScopeEmptyContentError'
  }
}

export class ModelScopeInvalidAnalysisError extends ModelScopeRetryableResponseError {
  constructor() {
    super('ModelScope analysis response did not match the required contract', 'INVALID_ANALYSIS')
    this.name = 'ModelScopeInvalidAnalysisError'
  }
}

export class ModelScopeInvalidKnowledgeAnswerError extends ModelScopeRetryableResponseError {
  constructor() {
    super('ModelScope knowledge answer did not match the required contract', 'INVALID_KNOWLEDGE_ANSWER')
    this.name = 'ModelScopeInvalidKnowledgeAnswerError'
  }
}

export class ModelScopeUnreadableHttpResponseError extends ModelScopeRetryableResponseError {
  constructor() {
    super('ModelScope HTTP response body could not be read', 'UNREADABLE_HTTP_RESPONSE')
    this.name = 'ModelScopeUnreadableHttpResponseError'
  }
}

export type SafeModelScopeErrorMetadata = {
  name: string
  status?: number
  code?: string
}

function modelScopeSdkErrorName(error: unknown): string | undefined {
  if (error instanceof OpenAI.APIUserAbortError) return 'APIUserAbortError'
  if (error instanceof OpenAI.APIConnectionTimeoutError) return 'APIConnectionTimeoutError'
  if (error instanceof OpenAI.APIConnectionError) return 'APIConnectionError'
  return undefined
}

export function safeModelScopeErrorMetadata(error: unknown): SafeModelScopeErrorMetadata {
  if (!error || typeof error !== 'object') return { name: 'UnknownError' }
  const value = error as {
    name?: unknown
    status?: unknown
    code?: unknown
    response?: { status?: unknown }
    constructor?: { name?: unknown }
  }
  const sdkName = modelScopeSdkErrorName(error)
  const publicName = typeof value.name === 'string' ? value.name : undefined
  const constructorName = typeof value.constructor?.name === 'string' ? value.constructor.name : undefined
  return {
    name: sdkName ?? (publicName && publicName !== 'Error' ? publicName : constructorName ?? publicName ?? 'Error'),
    status: typeof value.status === 'number'
      ? value.status
      : typeof value.response?.status === 'number'
        ? value.response.status
        : undefined,
    code: typeof value.code === 'string' ? value.code : undefined,
  }
}

/**
 * The OpenAI SDK parses successful JSON responses after fetch resolves. A
 * truncated body escapes as SyntaxError, while workerd can surface an aborted
 * response-body read as TypeError. Normalize only at this SDK boundary so a
 * TypeError from application code remains terminal.
 */
export function normalizeModelScopeSdkError(error: unknown): unknown {
  const name = safeModelScopeErrorMetadata(error).name
  return error instanceof SyntaxError || error instanceof TypeError || name === 'SyntaxError' || name === 'TypeError'
    ? new ModelScopeUnreadableHttpResponseError()
    : error
}

const RETRYABLE_ERROR_NAMES = new Set([
  'TimeoutError',
  'AbortError',
  'APIUserAbortError',
  'APIConnectionTimeoutError',
  'APIConnectionError',
])

const RETRYABLE_ERROR_CODES = new Set([
  'ENOTFOUND',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EAI_AGAIN',
])

const RETRYABLE_HTTP_STATUSES = new Set([404, 408, 410, 425, 429])

const RETRYABLE_PROVIDER_ERROR_CODES = new Set([
  'MODEL_ACCESS_DENIED',
  'MODEL_NOT_FOUND',
  'MODEL_NOT_SUPPORTED',
  'MODEL_OVERLOADED',
  'MODEL_UNAVAILABLE',
  'MODEL_DISABLED',
  'MODEL_DEPRECATED',
  'MODEL_OFFLINE',
  'MODEL_NOT_AVAILABLE',
  'MODEL_PERMISSION_DENIED',
  'MODEL_SERVICE_UNAVAILABLE',
])

function isModelErrorCode(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const code = value.replace(/([a-z])([A-Z])/g, '$1_$2').replace(/[.-]/g, '_')
  return RETRYABLE_PROVIDER_ERROR_CODES.has(code.toUpperCase())
}

// Inspect only explicit model failures. Never put provider messages into log metadata.
function hasModelFailureDetails(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const value = error as {
    message?: unknown
    code?: unknown
    type?: unknown
    error?: { message?: unknown; code?: unknown; type?: unknown }
  }
  const detail = value.error
  const raw = detail?.message ?? value.message
  const message = typeof raw === 'string' ? raw.slice(0, 512).replace(/^(?:400|403)\s+/, '').trim() : ''
  if (/invalid api key|incorrect api key|invalid token|authentication failed|insufficient quota|账号欠费|密钥无效|额度耗尽/i.test(message)) return false
  const codes = [value.code, value.type, detail?.code, detail?.type]
  if (codes.some(code => typeof code === 'string' && /^(?:invalid_api_key|invalid_token|authentication_error|insufficient_quota|quota_exceeded)$/i.test(code))) return false
  if (codes.some(isModelErrorCode)) return true
  return [
    /^(?:(?:the|this|requested|specified)\s+){0,2}model(?:\s+(?!parameter\b|field\b|argument\b)[`'"\w./:-]{1,160})?\s+(?:(?:is|has been)\s+)?(?:(?:currently|temporarily)\s+)?(?:not found|does not exist|not available|unavailable|no longer available|offline|disabled|discontinued|decommissioned|deprecated|retired|overloaded|not supported|access denied)\b/i,
    /^(?:you (?:do not|don't) have (?:access|permission) to (?:use |access )?|access denied (?:for|to) )(?:the |this )?model\b/i,
    /^(?:该|当前|指定的?)?模型\s*[`'"\w./:-]{0,160}\s*(?:已经|已被|已|暂时|当前)?(?:下线|下架|停用|停止服务|不存在|不可用|未开放|无访问权限)/,
    /^(?:您|你|当前用户)?(?:没有权限|无权|无权限)(?:访问|调用|使用)(?:该|此)?模型/,
  ].some(pattern => pattern.test(message))
}

export function parseModelScopeChatModels(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((model) => model.trim())
    .filter(Boolean)
}

export async function getModelScopeChatModels(): Promise<string[]> {
  const models = parseModelScopeChatModels(await getRuntimeEnvValue('MODELSCOPE_CHAT_MODEL'))
  if (models.length === 0) throw new ModelScopeConfigurationError()
  return models
}

export function isRetryableModelScopeRequestError(error: unknown): boolean {
  if (error instanceof HttpError) return false
  if (error instanceof ModelScopeRetryableResponseError) return true
  if (modelScopeSdkErrorName(error)) return true
  const metadata = safeModelScopeErrorMetadata(error)
  if (metadata.status === 401) return false
  if (metadata.status === 400 || metadata.status === 403) return hasModelFailureDetails(error)
  const retryableStatus = metadata.status !== undefined
    && (RETRYABLE_HTTP_STATUSES.has(metadata.status) || metadata.status >= 500)
  return retryableStatus
    || RETRYABLE_ERROR_NAMES.has(metadata.name)
    || (metadata.code !== undefined && RETRYABLE_ERROR_CODES.has(metadata.code))
    || isModelErrorCode(metadata.code)
}

type ModelScopeChatResponse = {
  choices?: Array<{
    message?: {
      content?: unknown
    }
  }>
}

export function readModelScopeChatContent(response: unknown): string {
  const choices = response && typeof response === 'object'
    ? (response as ModelScopeChatResponse).choices
    : undefined
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new ModelScopeMissingChoicesError()
  }

  const content = choices[0]?.message?.content
  const trimmed = typeof content === 'string' ? content.trim() : ''
  if (!trimmed) throw new ModelScopeEmptyContentError()
  return trimmed
}

export function modelScopeTerminalHttpError(error: unknown, operationLabel: string): HttpError | null {
  const { status } = safeModelScopeErrorMetadata(error)
  if (status === undefined) return null
  if (status === 401) return new HttpError(503, '模型服务认证失败，未切换模型')
  if ([400, 405, 415, 422].includes(status)) {
    return new HttpError(500, `${operationLabel}请求参数或接口不兼容，未切换模型`)
  }
  return new HttpError(502, `${operationLabel}模型请求失败（HTTP ${status}），未切换模型`)
}

export type ModelScopeFallbackOptions<T> = {
  operation: 'analyze' | 'translate' | 'knowledge-answer' | 'test'
  attempt(model: string, attempt: number, totalAttempts: number): Promise<T>
  onAttempt?(details: { model: string; attempt: number; totalAttempts: number }): void
  onRetry?(details: { completedAttempt: number; totalAttempts: number }): void
}

export type ModelScopeFallbackDependencies = {
  loadModels(): Promise<string[]>
  reserveQuota(): Promise<unknown>
}

const DEFAULT_FALLBACK_DEPENDENCIES: ModelScopeFallbackDependencies = {
  loadModels: getModelScopeChatModels,
  reserveQuota: reserveModelScopeApiCall,
}

export async function runModelScopeChatFallback<T>(
  options: ModelScopeFallbackOptions<T>,
  dependencies: ModelScopeFallbackDependencies = DEFAULT_FALLBACK_DEPENDENCIES,
): Promise<T> {
  const models = await dependencies.loadModels()
  if (models.length === 0) throw new ModelScopeConfigurationError()

  for (const [index, model] of models.entries()) {
    await dependencies.reserveQuota()
    const attempt = index + 1
    options.onAttempt?.({ model, attempt, totalAttempts: models.length })
    const started = Date.now()

    try {
      const result = await options.attempt(model, attempt, models.length)
      console.info('[modelscope]', {
        operation: options.operation,
        outcome: 'succeeded',
        model,
        elapsedMs: Date.now() - started,
      })
      return result
    } catch (error) {
      if (!isRetryableModelScopeRequestError(error)) throw error
      console.error('[modelscope]', {
        operation: options.operation,
        outcome: 'failed',
        model,
        elapsedMs: Date.now() - started,
        ...safeModelScopeErrorMetadata(error),
      })
      if (attempt < models.length) {
        options.onRetry?.({ completedAttempt: attempt, totalAttempts: models.length })
      }
    }
  }

  throw new ModelScopeModelsExhaustedError()
}

export async function createModelScopeClient(): Promise<OpenAI> {
  const apiKey = await getRuntimeEnvValue('MODELSCOPE_TOKEN_API_KEY')
  if (!apiKey) throw new ModelScopeConfigurationError('MODELSCOPE_TOKEN_API_KEY 未配置')

  return new OpenAI({
    baseURL: MODELSCOPE_BASE_URL,
    apiKey,
    maxRetries: 0,
  })
}

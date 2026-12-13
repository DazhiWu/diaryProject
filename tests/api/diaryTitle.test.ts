import { afterEach, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/diaries/title/route'
import { analyzeDiaryWithAI } from '@/lib/aiAnalysis'
import { checkAiRateLimit } from '@/lib/server/aiRateLimit'
import { createSession } from '@/lib/server/session'

vi.mock('@/lib/aiAnalysis', () => ({ analyzeDiaryWithAI: vi.fn() }))
vi.mock('@/lib/server/aiRateLimit', () => ({ checkAiRateLimit: vi.fn() }))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetAllMocks()
})

async function request(content: string, role: 'admin' | 'viewer' = 'admin') {
  vi.stubEnv('SESSION_SECRET', 'a'.repeat(32))
  vi.stubEnv('SESSION_VERSION', '1')
  const session = await createSession(role)
  return POST(new Request('http://localhost/api/diaries/title', {
    method: 'POST',
    headers: { Origin: 'http://localhost', Cookie: `diary_session=${session.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  }))
}

it('returns only the generated title for an administrator draft', async () => {
  vi.mocked(checkAiRateLimit).mockResolvedValue({ allowed: true, retryAfterSeconds: 60 })
  vi.mocked(analyzeDiaryWithAI).mockResolvedValue({ summary: '冬夜', emotion: '开心' })
  expect(await (await request('    晚上很冷')).json()).toEqual({ subtitle: '冬夜' })
  expect(analyzeDiaryWithAI).toHaveBeenCalledWith('晚上很冷')
})

it('rejects unauthorized, throttled and invalid drafts before model calls', async () => {
  expect((await request('正文', 'viewer')).status).toBe(403)
  vi.mocked(checkAiRateLimit).mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 30 })
  const response = await request('正文')
  expect(response.status).toBe(429)
  expect(response.headers.get('Retry-After')).toBe('30')
  vi.mocked(checkAiRateLimit).mockResolvedValue({ allowed: true, retryAfterSeconds: 60 })
  expect((await request('    ')).status).toBe(400)
  expect(analyzeDiaryWithAI).not.toHaveBeenCalled()
})

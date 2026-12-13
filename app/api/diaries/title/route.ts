import { NextResponse } from 'next/server'
import { analyzeDiaryWithAI } from '@/lib/aiAnalysis'
import { assertAllowedOrigin } from '@/lib/server/origin'
import { HttpError, readSession, requireAdmin } from '@/lib/server/session'
import { checkAiRateLimit } from '@/lib/server/aiRateLimit'
import { FIELD_LIMITS, readJsonBody, REQUEST_LIMITS, stringField } from '@/lib/server/requestLimits'

export async function POST(request: Request) {
  try {
    await assertAllowedOrigin(request)
    requireAdmin(await readSession(request.headers.get('cookie')))
    const limit = await checkAiRateLimit(request)
    if (!limit.allowed) {
      return NextResponse.json({ error: '请求过于频繁，请稍后重试' }, {
        status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      })
    }
    const body = await readJsonBody(request, REQUEST_LIMITS.modelJson) as { content?: unknown } | null
    const content = stringField(body?.content, 'diary content', { min: 1, max: FIELD_LIMITS.modelInput, trim: true })
    const { summary } = await analyzeDiaryWithAI(content)
    return NextResponse.json({ subtitle: stringField(summary, 'subtitle', { min: 1, max: FIELD_LIMITS.diarySubtitle }) })
  } catch (error) {
    return error instanceof HttpError
      ? NextResponse.json({ error: error.message }, { status: error.status })
      : NextResponse.json({ error: '标题生成失败' }, { status: 500 })
  }
}

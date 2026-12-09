import { NextResponse } from 'next/server'

import { assertAllowedOrigin } from '@/lib/server/origin'
import { HttpError, readSession, requireAdmin } from '@/lib/server/session'
import { FIELD_LIMITS, fileField, readFormDataBody, REQUEST_LIMITS } from '@/lib/server/requestLimits'
import { createYearlyImage } from '@/lib/server/yearlyImages'
import { yearlyRouteYear } from '@/lib/server/yearlyOwnership'

function responseFor(error: unknown) { return error instanceof HttpError ? NextResponse.json({ error: error.message }, { status: error.status }) : NextResponse.json({ error: 'Media request failed' }, { status: 500 }) }
export async function POST(request: Request, { params }: { params: Promise<{ year: string }> }) {
  try {
    await assertAllowedOrigin(request); requireAdmin(await readSession(request.headers.get('cookie')))
    const year = yearlyRouteYear((await params).year); const form = await readFormDataBody(request, REQUEST_LIMITS.imageForm); const file = fileField(form.get('file'), { maximumBytes: FIELD_LIMITS.diaryImageBytes, mimeType: 'image/webp' })
    const result = await createYearlyImage(year, file)
    if (!result.ok) return NextResponse.json(result, { status: 500 })
    const { id, path, updatedAt } = result
    return NextResponse.json({ id, path, updatedAt }, { status: 201 })
  } catch (error) { return responseFor(error) }
}

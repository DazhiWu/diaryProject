import { NextResponse } from 'next/server'

import { diaryError, diaryId, type DiaryContext } from '@/lib/server/diaryRoute'
import { getDiaryById } from '@/lib/server/diaryAccess'
import { assertAllowedOrigin } from '@/lib/server/origin'
import { HttpError, readSession, requireAdmin } from '@/lib/server/session'
import { mutateDiary } from '@/lib/server/diaryMutation'
import { assertDiaryImagePathMatchesDate } from '@/lib/server/pathRules'
import { exactDateField, FIELD_LIMITS, readJsonBody, REQUEST_LIMITS, stringArrayField, stringField } from '@/lib/server/requestLimits'

export async function GET(request: Request, { params }: DiaryContext) {
  try {
    const session = await readSession(request.headers.get('cookie'))
    return NextResponse.json(await getDiaryById(diaryId(await params), session?.role ?? 'guest'))
  } catch (error) {
    return diaryError(error)
  }
}

export async function PATCH(request: Request, { params }: DiaryContext) {
  try {
    const id = diaryId(await params)
    await assertAllowedOrigin(request)
    requireAdmin(await readSession(request.headers.get('cookie')))
    const body = await readJsonBody(request, REQUEST_LIMITS.diaryJson) as Record<string, unknown> | null
    if (!body) throw new HttpError(400, 'Invalid diary')
    const values = {
      date: exactDateField(body.date, 'diary date'),
      content: stringField(body.content, 'diary content', { min: 1, max: FIELD_LIMITS.diaryContent }),
      subtitle: stringField(body.subtitle, 'diary subtitle', { max: FIELD_LIMITS.diarySubtitle }),
      image_paths: stringArrayField(body.image_paths, 'diary image paths', FIELD_LIMITS.diaryImages),
      staged: stringArrayField(body.staged ?? [], 'staged photos', 256),
    }
    const expected = stringArrayField(body.expected, 'original images', FIELD_LIMITS.diaryImages)
    for (const path of values.image_paths) assertDiaryImagePathMatchesDate(path, values.date)
    if (new Set(values.image_paths).size !== values.image_paths.length) throw new HttpError(400, 'Duplicate images')
    return NextResponse.json(await mutateDiary(id, values, expected))
  } catch (error) {
    return diaryError(error)
  }
}

export async function DELETE(request: Request, { params }: DiaryContext) {
  try {
    await assertAllowedOrigin(request)
    requireAdmin(await readSession(request.headers.get('cookie')))
    return NextResponse.json(await mutateDiary(diaryId(await params), null, null))
  } catch (error) {
    return diaryError(error)
  }
}

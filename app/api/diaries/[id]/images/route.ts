import { NextResponse } from 'next/server'
import { diaryError, diaryId, type DiaryContext } from '@/lib/server/diaryRoute'
import { mutateDiary } from '@/lib/server/diaryMutation'
import { assertAllowedOrigin } from '@/lib/server/origin'
import { DIARY_BUCKET, assertDiaryImagePathMatchesDate } from '@/lib/server/pathRules'
import { HttpError, readSession, requireAdmin } from '@/lib/server/session'
import { getSupabaseAdmin } from '@/lib/server/supabaseAdmin'
import { exactDateField, FIELD_LIMITS, fileField, readFormDataBody, readJsonBody, REQUEST_LIMITS, stringArrayField } from '@/lib/server/requestLimits'

export async function POST(request: Request, { params }: DiaryContext) {
  try {
    await assertAllowedOrigin(request)
    requireAdmin(await readSession(request.headers.get('cookie')))
    const id = diaryId(await params)
    const form = await readFormDataBody(request, REQUEST_LIMITS.imageForm)
    const token = form.get('token')
    if (typeof token !== 'string'
      || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/iu.test(token)) {
      throw new HttpError(400, 'Invalid upload')
    }
    const date = exactDateField(form.get('date'), 'date')
    const file = fileField(form.get('file'), { maximumBytes: FIELD_LIMITS.diaryImageBytes, mimeType: 'image/webp' })
    const db = await getSupabaseAdmin()
    const { data: path, error } = await db.rpc('reserve_diary_upload', { p_id: id, p_date: date, p_token: token })
    if (error || !path) throw new HttpError(error?.code === '40001' ? 409 : 500, '无法预留照片路径，请确认日记日期')
    assertDiaryImagePathMatchesDate(path, date)
    const bucket = db.storage.from(DIARY_BUCKET)
    const upload = await bucket.upload(path, file, { upsert: false, contentType: 'image/webp' })
    // A lost response may leave a complete object at this token's unique path.
    if (upload.error && !(await bucket.exists(path)).data) throw new HttpError(502, '照片上传失败，请重试')
    return NextResponse.json({ path }, { status: 201 })
  } catch (error) {
    return diaryError(error)
  }
}

export async function DELETE(request: Request, { params }: DiaryContext) {
  try {
    await assertAllowedOrigin(request)
    requireAdmin(await readSession(request.headers.get('cookie')))
    const id = diaryId(await params)
    const discard = stringArrayField(await readJsonBody(request, REQUEST_LIMITS.diaryJson), 'tokens', 256, 36)
    return NextResponse.json(await mutateDiary(id, { discard }, null))
  } catch (error) {
    return NextResponse.json({ error: '清理未提交照片失败' }, { status: error instanceof HttpError ? error.status : 500 })
  }
}

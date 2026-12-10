import { NextResponse } from 'next/server'

import { assertAllowedOrigin } from '@/lib/server/origin'
import { HttpError, readSession, requireAdmin } from '@/lib/server/session'
import { exactDateField, FIELD_LIMITS, fileField, readFormDataBody, REQUEST_LIMITS } from '@/lib/server/requestLimits'
import { getSupabaseAdmin } from '@/lib/server/supabaseAdmin'
import { yearlyMediaUrl } from '@/lib/server/media'
import { createYearlyImage } from '@/lib/server/yearlyImages'
import { yearlyRouteYear, yearlySummaryId } from '@/lib/server/yearlyOwnership'

const privateHeaders = { 'Cache-Control': 'private, no-store' }

function responseFor(error: unknown) { return error instanceof HttpError ? NextResponse.json({ error: error.message }, { status: error.status }) : NextResponse.json({ error: 'Media request failed' }, { status: 500 }) }

export async function GET(request: Request, { params }: { params: Promise<{ year: string }> }) {
  try {
    requireAdmin(await readSession(request.headers.get('cookie')))
    const year = yearlyRouteYear((await params).year)
    const supabase = await getSupabaseAdmin()
    const summaryId = await yearlySummaryId(supabase, year)
    const images = []
    const pageSize = 500
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase.from('yearly_images')
        .select('id,storage_path,updated_at,photo_date,source_diary_path')
        .eq('yearly_summary_id', summaryId).order('id').range(offset, offset + pageSize - 1)
      if (error) throw new Error('Yearly image list failed')
      images.push(...data.map((image) => ({
        id: image.id, path: image.storage_path, alt: `年度照片 ${image.id}`,
        url: yearlyMediaUrl(image.storage_path, image.updated_at),
        date: image.photo_date, sourcePath: image.source_diary_path,
      })))
      if (data.length < pageSize) break
    }
    return NextResponse.json(images, { headers: privateHeaders })
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return NextResponse.json([], { headers: privateHeaders })
    return responseFor(error)
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ year: string }> }) {
  try {
    await assertAllowedOrigin(request); requireAdmin(await readSession(request.headers.get('cookie')))
    const year = yearlyRouteYear((await params).year); const form = await readFormDataBody(request, REQUEST_LIMITS.imageForm); const file = fileField(form.get('file'), { maximumBytes: FIELD_LIMITS.diaryImageBytes, mimeType: 'image/webp' })
    const date = form.get('date')
    const token = form.get('uploadToken')
    if (token !== null && (typeof token !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(token))) {
      throw new HttpError(400, 'Invalid upload token')
    }
    const result = await createYearlyImage(year, file, {
      photoDate: date === null ? undefined : exactDateField(date, 'photo date'),
      uploadToken: token ?? undefined,
    })
    if (!result.ok) return NextResponse.json(result, { status: 500 })
    const { id, path, updatedAt } = result
    return NextResponse.json({ id, path, updatedAt }, { status: 201 })
  } catch (error) { return responseFor(error) }
}

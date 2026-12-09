import { NextResponse } from 'next/server'

import { createSupabaseMediaStore } from '@/lib/server/media'
import { assertAllowedOrigin } from '@/lib/server/origin'
import { DIARY_BUCKET } from '@/lib/server/pathRules'
import { FIELD_LIMITS, fileField, readFormDataBody, REQUEST_LIMITS, stringField } from '@/lib/server/requestLimits'
import { HttpError, readSession, requireAdmin } from '@/lib/server/session'
import { getSupabaseAdmin } from '@/lib/server/supabaseAdmin'
import { createYearlyImage, yearlyDiaryPhotoDate } from '@/lib/server/yearlyImages'
import { yearlyRouteYear } from '@/lib/server/yearlyOwnership'

const PAGE_SIZE = 24
const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store' }
type Context = { params: Promise<{ year: string }> }

function responseFor(error: unknown): Response {
  const known = error instanceof HttpError
  return NextResponse.json(
    { error: known ? error.message : 'Diary image request failed' },
    { status: known ? error.status : 500, headers: PRIVATE_HEADERS },
  )
}

export async function GET(request: Request, { params }: Context) {
  try {
    requireAdmin(await readSession(request.headers.get('cookie')))
    const year = yearlyRouteYear((await params).year)
    const { searchParams } = new URL(request.url)
    const paths = searchParams.getAll('path')
    if (paths.length === 1) {
      const [path] = paths
      yearlyDiaryPhotoDate(year, path)
      const store = await createSupabaseMediaStore()
      const { body } = await store.download(DIARY_BUCKET, path, null)
      if (!body) throw new HttpError(404, 'Image not found')
      return new Response(body, {
        headers: { ...PRIVATE_HEADERS, 'Content-Type': 'image/webp', 'X-Content-Type-Options': 'nosniff' },
      })
    }
    const offsetText = searchParams.get('offset') ?? '0'
    const offset = Number(offsetText)
    if (paths.length || !/^\d+$/u.test(offsetText) || !Number.isSafeInteger(offset + PAGE_SIZE)) {
      throw new HttpError(400, 'Invalid diary image page')
    }

    const supabase = await getSupabaseAdmin()
    const { data, error } = await supabase.storage.from(DIARY_BUCKET).list(year, {
      limit: PAGE_SIZE + 1, offset, sortBy: { column: 'name', order: 'asc' },
    })
    if (error) throw new Error('Diary image list failed')
    const images = data.slice(0, PAGE_SIZE).flatMap((object) => {
      if (!object.id || !/^[0-9]{8}_[0-9]+[.]webp$/u.test(object.name)) return []
      const path = `${year}/${object.name}`
      try {
        const date = yearlyDiaryPhotoDate(year, path)
        return [{ path, date, url: `/api/yearly-summaries/${year}/images/diary?path=${encodeURIComponent(path)}` }]
      } catch (error) {
        if (error instanceof HttpError) return []
        throw error
      }
    })
    return NextResponse.json(
      {
        images,
        previousOffset: offset ? Math.max(0, offset - PAGE_SIZE) : null,
        nextOffset: data.length > PAGE_SIZE ? offset + PAGE_SIZE : null,
      },
      { headers: PRIVATE_HEADERS },
    )
  } catch (error) {
    return responseFor(error)
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    await assertAllowedOrigin(request)
    requireAdmin(await readSession(request.headers.get('cookie')))
    const year = yearlyRouteYear((await params).year)
    const form = await readFormDataBody(request, REQUEST_LIMITS.imageForm)
    const path = stringField(form.get('path'), 'diary image path', { min: 1, max: 128 })
    yearlyDiaryPhotoDate(year, path)
    const file = fileField(form.get('file'), { maximumBytes: FIELD_LIMITS.diaryImageBytes, mimeType: 'image/webp' })
    const result = await createYearlyImage(year, file)
    if (!result.ok) return NextResponse.json(result, { status: 500, headers: PRIVATE_HEADERS })
    const { id, path: storedPath, updatedAt } = result
    return NextResponse.json({ id, path: storedPath, updatedAt }, { status: 201, headers: PRIVATE_HEADERS })
  } catch (error) {
    return responseFor(error)
  }
}

import { NextResponse } from 'next/server'

import { createSupabaseMediaStore } from '@/lib/server/media'
import { assertAllowedOrigin } from '@/lib/server/origin'
import { DIARY_BUCKET } from '@/lib/server/pathRules'
import { FIELD_LIMITS, fileField, readFormDataBody, REQUEST_LIMITS, stringField } from '@/lib/server/requestLimits'
import { HttpError, readSession, requireAdmin } from '@/lib/server/session'
import { getSupabaseAdmin } from '@/lib/server/supabaseAdmin'
import { createYearlyImage, yearlyDiaryPhotoDate } from '@/lib/server/yearlyImages'
import { yearlyRouteYear } from '@/lib/server/yearlyOwnership'

const STORAGE_PAGE_SIZE = 1000
const LEGACY_PAGE_SIZE = 24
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
    if (paths.length) throw new HttpError(400, 'Invalid diary image path')
    const offsetText = searchParams.get('offset')
    const legacyOffset = Number(offsetText)
    if (offsetText !== null && (!/^\d+$/u.test(offsetText) || !Number.isSafeInteger(legacyOffset + LEGACY_PAGE_SIZE))) {
      throw new HttpError(400, 'Invalid diary image page')
    }

    const supabase = await getSupabaseAdmin()
    const bucket = supabase.storage.from(DIARY_BUCKET)
    const images = []
    for (let offset = 0; ; offset += STORAGE_PAGE_SIZE) {
      const { data, error } = await bucket.list(year, {
        limit: STORAGE_PAGE_SIZE, offset, sortBy: { column: 'name', order: 'asc' },
      })
      if (error) throw new Error('Diary image list failed')
      for (const object of data) {
        if (!object.id || !/^[0-9]{8}_[0-9]+[.]webp$/u.test(object.name)) continue
        const path = `${year}/${object.name}`
        try {
          const date = yearlyDiaryPhotoDate(year, path)
          images.push({ path, date, url: `/api/yearly-summaries/${year}/images/diary?path=${encodeURIComponent(path)}` })
        } catch (error) {
          if (!(error instanceof HttpError)) throw error
        }
      }
      if (data.length < STORAGE_PAGE_SIZE) break
    }
    if (offsetText !== null) {
      const next = legacyOffset + LEGACY_PAGE_SIZE
      return NextResponse.json({
        images: images.slice(legacyOffset, next),
        previousOffset: legacyOffset ? Math.max(0, legacyOffset - LEGACY_PAGE_SIZE) : null,
        nextOffset: images.length > next ? next : null,
      }, { headers: PRIVATE_HEADERS })
    }
    return NextResponse.json(images, { headers: PRIVATE_HEADERS })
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
    const photoDate = yearlyDiaryPhotoDate(year, path)
    const file = fileField(form.get('file'), { maximumBytes: FIELD_LIMITS.diaryImageBytes, mimeType: 'image/webp' })
    const result = await createYearlyImage(year, file, { photoDate, sourcePath: path })
    if (!result.ok) return NextResponse.json(result, { status: 500, headers: PRIVATE_HEADERS })
    const { id, path: storedPath, updatedAt } = result
    return NextResponse.json({ id, path: storedPath, updatedAt }, { status: 201, headers: PRIVATE_HEADERS })
  } catch (error) {
    return responseFor(error)
  }
}

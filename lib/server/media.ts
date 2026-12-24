import 'server-only'

import { requireServerEnv } from '@/lib/server/env'
import { HttpError, type Role } from '@/lib/server/session'
import { DIARY_BUCKET, parseAudioPath, parseDiaryImagePath, parseSingleRange, parseYearlyImagePath, YEARLY_BUCKET } from '@/lib/server/pathRules'
import { getSupabaseAdmin } from '@/lib/server/supabaseAdmin'

const AUDIO_BUCKET = 'audio_messages'

type Range = { start: number; end: number; length: number }
type Owner = { id: number | string }
type Download = { body: ReadableStream<Uint8Array> | null; contentType: string | null; size: number }
type MediaStat = { contentType: string | null; size: number }

class MediaRuntimeError extends Error {
  constructor(readonly stage: string, message: string, readonly code?: string, readonly dataType?: string) { super(message) }
}

export interface MediaStore {
  eventPhoto(id: number, index: number): Promise<string | null>
  diaryOwner(path: string): Promise<Owner | null>
  latestDiaryIds(): Promise<number[]>
  yearlyOwner(path: string): Promise<Owner | null>
  audioOwner(path: string): Promise<Owner | null>
  stat(bucket: string, path: string): Promise<MediaStat>
  download(bucket: string, path: string, range: Range | null): Promise<Download>
}

function responseFor(error: unknown): Response {
  if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status })
  const detail = error instanceof MediaRuntimeError
    ? { stage: error.stage, errorType: error.constructor.name, code: error.code, message: error.message, dataType: error.dataType }
    : { stage: 'unexpected', errorType: error instanceof Error ? error.constructor.name : typeof error, message: 'Media runtime failure' }
  console.error('[media-proxy]', detail)
  return Response.json({ error: 'Media request failed' }, { status: 500 })
}

function requestedPath(request: Request): string {
  const values = new URL(request.url).searchParams.getAll('path')
  if (values.length !== 1) throw new HttpError(400, 'Invalid media path')
  return values[0]
}

function imageResponse(download: Download): Response {
  if (!download.body) throw new HttpError(404, 'Media not found')
  return new Response(download.body, { headers: { 'Content-Type': download.contentType ?? 'image/webp', 'Cache-Control': 'private, max-age=300' } })
}

export async function eventMedia(request: Request, store: MediaStore): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams
    const id = Number(params.get('id'))
    const index = Number(params.get('index') || -1)
    if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(index) || index < 0) {
      throw new HttpError(400, 'Invalid event photo')
    }
    const path = await store.eventPhoto(id, index)
    if (!path) throw new HttpError(404, 'Media not found')
    parseDiaryImagePath(path)
    if (!await store.diaryOwner(path)) throw new HttpError(404, 'Media not found')
    const response = imageResponse(await store.download(DIARY_BUCKET, path, null))
    response.headers.set('Cache-Control', 'private, no-store')
    return response
  } catch (error) { return responseFor(error) }
}

export async function diaryMedia(request: Request, role: Role, store: MediaStore): Promise<Response> {
  try {
    const path = requestedPath(request)
    parseDiaryImagePath(path)
    const owner = await store.diaryOwner(path)
    if (!owner) throw new HttpError(404, 'Media not found')
    if (role === 'guest' && !(await store.latestDiaryIds()).includes(Number(owner.id))) throw new HttpError(403, 'Forbidden')
    return imageResponse(await store.download(DIARY_BUCKET, path, null))
  } catch (error) { return responseFor(error) }
}

export async function yearlyMedia(request: Request, _role: Role, store: MediaStore): Promise<Response> {
  try {
    const path = requestedPath(request)
    const { year, sequence, bucket } = parseYearlyImagePath(path)
    if (await store.yearlyOwner(path)) return imageResponse(await store.download(bucket, path, null))
    if (year === null) {
      const migratedPath = `2025/${sequence}.webp`
      if (await store.yearlyOwner(migratedPath)) return imageResponse(await store.download(YEARLY_BUCKET, migratedPath, null))
    }
    throw new HttpError(404, 'Media not found')
  } catch (error) { return responseFor(error) }
}

export async function audioMedia(request: Request, role: Role, store: MediaStore): Promise<Response> {
  try {
    const path = requestedPath(request)
    parseAudioPath(path)
    const owner = await store.audioOwner(path)
    if (!owner) throw new HttpError(404, 'Media not found')
    if (role !== 'admin') throw new HttpError(403, 'Forbidden')
    const stat = await store.stat(AUDIO_BUCKET, path)
    const range = parseSingleRange(request.headers.get('range'), stat.size)
    const download = await store.download(AUDIO_BUCKET, path, range)
    if (!download.body) throw new HttpError(404, 'Media not found')
    const headers = new Headers({ 'Content-Type': download.contentType ?? stat.contentType ?? 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Content-Length': String(range?.length ?? stat.size), 'Cache-Control': 'private, max-age=300' })
    if (range) headers.set('Content-Range', `bytes ${range.start}-${range.end}/${stat.size}`)
    return new Response(download.body, { status: range ? 206 : 200, headers })
  } catch (error) { return responseFor(error) }
}

export function diaryMediaUrl(path: string, modifiedAt: string | Date | null | undefined): string {
  return `/api/media/diary?path=${encodeURIComponent(path)}&v=${encodeURIComponent(modifiedAt instanceof Date ? modifiedAt.toISOString() : modifiedAt ?? '')}`
}

export function yearlyMediaUrl(path: string, updatedAt: string | Date | null | undefined): string {
  return `/api/media/yearly?path=${encodeURIComponent(path)}&v=${encodeURIComponent(updatedAt instanceof Date ? updatedAt.toISOString() : updatedAt ?? '')}`
}

export function audioMediaUrl(path: string): string { return `/api/media/audio?path=${encodeURIComponent(path)}` }

export function storageSizeFromContentRange(value: string | null): number {
  const match = /^bytes \d+-\d+\/(\d+)$/u.exec(value ?? '')
  const size = Number(match?.[1])
  if (!Number.isSafeInteger(size) || size < 1) throw new MediaRuntimeError('storage-range-stat', 'Invalid storage range response')
  return size
}

function bodyType(body: ReadableStream<Uint8Array> | null): string {
  return body?.constructor?.name ?? 'null'
}

async function storageError(response: Response, stage: string): Promise<MediaRuntimeError> {
  const detail = await response.json().catch(() => null) as { code?: unknown; message?: unknown } | null
  const code = typeof detail?.code === 'string' ? detail.code : String(response.status)
  const message = typeof detail?.message === 'string' ? detail.message.slice(0, 160) : `Storage request failed (${response.status})`
  return new MediaRuntimeError(stage, message, code, bodyType(response.body))
}

export function storageObjectUrl(storageUrl: string, bucket: string, path: string): string {
  const objectPath = path.split('/').map(encodeURIComponent).join('/')
  return new URL(`/storage/v1/object/${encodeURIComponent(bucket)}/${objectPath}`, storageUrl.trim()).toString()
}

export function streamStorageBody(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>())
}

export function jsonbContainsPath(path: string): string {
  return JSON.stringify([path])
}

async function storageFetch(bucket: string, path: string, init: RequestInit): Promise<Response> {
  const [url, serviceRole] = await Promise.all([requireServerEnv('SUPABASE_URL'), requireServerEnv('SUPABASE_SERVICE_ROLE_KEY')])
  try {
    return await fetch(storageObjectUrl(url, bucket, path), { ...init, headers: { Authorization: `Bearer ${serviceRole}`, apikey: serviceRole, ...init.headers } })
  } catch {
    throw new MediaRuntimeError('storage-fetch', 'Storage request failed')
  }
}

export async function createSupabaseMediaStore(): Promise<MediaStore> {
  const supabase = await getSupabaseAdmin()
  async function metadata(table: string, column: string, path: string): Promise<Owner | null> {
    const query = table === 'diaryContent'
      ? supabase.from(table).select('id').contains(column, jsonbContainsPath(path)).maybeSingle()
      : supabase.from(table).select('id').eq(column, path).maybeSingle()
    const { data, error } = await query
    if (error) throw new MediaRuntimeError('metadata-query', 'Media metadata query failed', error.code)
    return data as Owner | null
  }
  return {
    async eventPhoto(id, index) {
      const { data, error } = await supabase.from('important_events').select('photo_paths').eq('id', id).maybeSingle()
      if (error) throw new MediaRuntimeError('metadata-query', 'Event photo query failed', error.code)
      return data?.photo_paths?.[index] ?? null
    },
    diaryOwner: (path) => metadata('diaryContent', 'image_paths', path),
    latestDiaryIds: async () => {
      const { data, error } = await supabase.from('diaryContent').select('id').order('date', { ascending: false }).limit(5)
      if (error) throw new Error('Latest diary query failed')
      return (data ?? []).map((row) => Number(row.id))
    },
    yearlyOwner: (path) => metadata('yearly_images', 'storage_path', path),
    audioOwner: (path) => metadata('audio_messages', 'audio_path', path),
    stat: async (bucket, path) => {
      const response = await storageFetch(bucket, path, { headers: { Range: 'bytes=0-0' } })
      if (response.status === 404) throw new HttpError(404, 'Media not found')
      if (response.status !== 206) throw await storageError(response, 'storage-range-stat')
      const size = storageSizeFromContentRange(response.headers.get('content-range'))
      await response.body?.cancel()
      return { contentType: response.headers.get('content-type'), size }
    },
    download: async (bucket, path, range) => {
      const response = await storageFetch(bucket, path, { headers: range ? { Range: `bytes=${range.start}-${range.end}` } : undefined })
      if (response.status === 404) throw new HttpError(404, 'Media not found')
      if (!response.ok || (range && response.status !== 206)) throw await storageError(response, 'storage-download')
      return { body: response.body ? streamStorageBody(response.body) : null, contentType: response.headers.get('content-type'), size: Number(response.headers.get('content-length')) || 0 }
    },
  }
}

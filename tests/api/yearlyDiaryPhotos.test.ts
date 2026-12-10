import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const storage = vi.hoisted(() => ({
  list: vi.fn(),
  upload: vi.fn(async () => ({ error: null })),
  download: vi.fn(),
}))
const database = vi.hoisted(() => ({
  reserve: vi.fn(async () => ({ data: 8, error: null })),
  insert: vi.fn(),
  lookup: vi.fn(),
}))

vi.mock('@/lib/server/media', () => ({
  createSupabaseMediaStore: async () => ({ download: storage.download }),
}))

vi.mock('@/lib/server/supabaseAdmin', () => ({
  getSupabaseAdmin: async () => ({
    storage: {
      from: (name: string) => {
        if (name === 'Diary_Images') return { list: storage.list }
        expect(name).toBe('Summary_Images')
        return { upload: storage.upload }
      },
    },
    rpc: database.reserve,
    from: (table: string) => table === 'yearly_summaries'
      ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 3 }, error: null }) }) }) }
      : { insert: database.insert, select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: database.lookup }) }) }) },
  }),
}))

import { GET, POST } from '@/app/api/yearly-summaries/[year]/images/diary/route'
import { POST as upload } from '@/app/api/yearly-summaries/[year]/images/route'
import { createSession, type AuthenticatedRole } from '@/lib/server/session'
import type { DiaryPhoto } from '@/lib/yearlySummaryApi'

const route = 'http://localhost/api/yearly-summaries/2026/images/diary'
const context = { params: Promise.resolve({ year: '2026' }) }
const source = '2026/20261201_1.webp'

async function request(url: string, role?: AuthenticatedRole, photo?: { path?: string; mimeType?: string; date?: string; uploadToken?: string }) {
  const headers = new Headers({ Origin: 'http://localhost' })
  if (role) headers.set('Cookie', `diary_session=${(await createSession(role)).token}`)
  if (!photo) return new Request(url, { headers })
  const body = new FormData()
  if (photo.path) body.set('path', photo.path)
  if (photo.date) body.set('date', photo.date)
  if (photo.uploadToken) body.set('uploadToken', photo.uploadToken)
  body.set('file', new File(['dated WebP fixture'], 'dated.webp', { type: photo.mimeType ?? 'image/webp' }))
  return new Request(url, { headers, method: 'POST', body })
}

describe('yearly diary photo picker', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    database.lookup.mockResolvedValue({ data: null, error: null })
    vi.stubEnv('SESSION_SECRET', 'a'.repeat(32))
    vi.stubEnv('SESSION_VERSION', '1')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('requires an administrator for listing, previewing and importing', async () => {
    expect((await GET(await request(route), context)).status).toBe(401)
    expect((await GET(await request(`${route}?path=${source}`, 'viewer'), context)).status).toBe(403)
    expect((await POST(await request(route, 'viewer', { path: source }), context)).status).toBe(403)
    expect(storage.list).not.toHaveBeenCalled()
    expect(storage.download).not.toHaveBeenCalled()
    expect(database.reserve).not.toHaveBeenCalled()
  })

  it('lists the selected Storage folder from earliest to latest and omits non-photo objects', async () => {
    storage.list.mockResolvedValue({
      data: [
        ...Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, name: `20260101_${i}.webp` })),
        { id: 'invalid', name: '20260230_2.webp' },
        { id: 'photo', name: '20261201_1.webp' },
        { id: 'later', name: '20261202_1.webp' },
        { id: null, name: 'subdirectory' },
        { id: 'next-page', name: '20261203_1.webp' },
      ],
      error: null,
    })
    const response = await GET(await request(route, 'admin'), context)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    const photos = await response.json() as DiaryPhoto[]
    expect(photos[0].date).toBe('2026-01-01')
    expect(photos.at(-3)).toMatchObject({ path: source, date: '2026-12-01' })
    expect(photos.at(-1)?.date).toBe('2026-12-03')
    expect(photos).toHaveLength(23)
    expect(storage.list).toHaveBeenCalledWith('2026', {
      limit: 1000, offset: 0, sortBy: { column: 'name', order: 'asc' },
    })
  })

  it('rejects a different year before retrieving or reserving a photo', async () => {
    const path = '2025/20251201_1.webp'
    expect((await GET(await request(`${route}?path=${path}`, 'admin'), context)).status).toBe(400)
    expect((await POST(await request(route, 'admin', { path }), context)).status).toBe(400)
    expect(storage.download).not.toHaveBeenCalled()
    expect(database.reserve).not.toHaveBeenCalled()
  })

  it('rejects imported images that are not marked as WebP', async () => {
    expect((await POST(await request(route, 'admin', { path: source, mimeType: 'image/jpeg' }), context)).status).toBe(400)
    expect(database.reserve).not.toHaveBeenCalled()
    expect(storage.upload).not.toHaveBeenCalled()
  })

  it('uploads the rendered WebP into the selected gallery using its reserved number', async () => {
    database.insert.mockReturnValue({
      select: () => ({ single: async () => ({ data: { id: 4, updated_at: '2026-12-09' }, error: null }) }),
    })
    const response = await POST(await request(route, 'admin', { path: source }), context)
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ id: 4, path: '2026/8.webp', updatedAt: '2026-12-09' })
    expect(database.reserve).toHaveBeenCalledWith('reserve_yearly_image_sequence', { p_summary_id: 3 })
    expect(storage.upload).toHaveBeenCalledWith('2026/8.webp', expect.objectContaining({ name: 'dated.webp', type: 'image/webp' }), {
      cacheControl: '3600', upsert: false, contentType: 'image/webp',
    })
    expect(database.insert).toHaveBeenCalledWith(expect.objectContaining({
      yearly_summary_id: 3, storage_path: '2026/8.webp', source_diary_path: source, photo_date: '2026-12-01',
    }))
  })

  it('returns the existing gallery image when an import is retried', async () => {
    database.lookup.mockResolvedValue({ data: { id: 4, storage_path: '2026/8.webp', updated_at: '2026-12-09' }, error: null })
    const response = await POST(await request(route, 'admin', { path: source }), context)
    expect((await response.json())).toMatchObject({ id: 4, path: '2026/8.webp' })
    expect(database.reserve).not.toHaveBeenCalled()
    expect(storage.upload).not.toHaveBeenCalled()
  })

  it('keeps the shared manual date and retry token without linking the upload to a diary', async () => {
    const uploadToken = '9ee82f80-9870-4a64-b843-dbbe6be62fac'
    database.insert.mockReturnValue({
      select: () => ({ single: async () => ({ data: { id: 4, updated_at: null }, error: null }) }),
    })
    const response = await upload(await request(route.replace(/\/diary$/u, ''), 'admin', { date: '2026-08-20', uploadToken }), context)
    expect(response.status).toBe(201)
    expect(database.insert).toHaveBeenCalledWith(expect.objectContaining({
      source_diary_path: null, photo_date: '2026-08-20', upload_token: uploadToken,
    }))
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const storage = vi.hoisted(() => ({
  list: vi.fn(),
  upload: vi.fn(async () => ({ error: null })),
  download: vi.fn(),
}))
const database = vi.hoisted(() => ({
  reserve: vi.fn(async () => ({ data: 8, error: null })),
  insert: vi.fn(),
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
      : { insert: database.insert },
  }),
}))

import { GET, POST } from '@/app/api/yearly-summaries/[year]/images/diary/route'
import { createSession, type AuthenticatedRole } from '@/lib/server/session'
import type { DiaryPhotoPage } from '@/lib/yearlySummaryApi'

const route = 'http://localhost/api/yearly-summaries/2026/images/diary'
const context = { params: Promise.resolve({ year: '2026' }) }
const source = '2026/20261201_1.webp'

async function request(url: string, role?: AuthenticatedRole, photo?: { path: string; mimeType?: string }) {
  const headers = new Headers({ Origin: 'http://localhost' })
  if (role) headers.set('Cookie', `diary_session=${(await createSession(role)).token}`)
  if (!photo) return new Request(url, { headers })
  const body = new FormData()
  body.set('path', photo.path)
  body.set('file', new File(['dated WebP fixture'], 'dated.webp', { type: photo.mimeType ?? 'image/webp' }))
  return new Request(url, { headers, method: 'POST', body })
}

describe('yearly diary photo picker', () => {
  beforeEach(() => {
    vi.clearAllMocks()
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

  it('paginates the selected Storage folder from earliest to latest and omits non-photo objects', async () => {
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
    const response = await GET(await request(`${route}?offset=24`, 'admin'), context)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    const page = await response.json() as DiaryPhotoPage
    expect(page.images[0].date).toBe('2026-01-01')
    expect(page.images.at(-2)).toMatchObject({ path: source, date: '2026-12-01' })
    expect(page.images.at(-1)?.date).toBe('2026-12-02')
    expect(page.images).toHaveLength(22)
    expect(page).toMatchObject({ previousOffset: 0, nextOffset: 48 })
    expect(storage.list).toHaveBeenCalledWith('2026', {
      limit: 25, offset: 24, sortBy: { column: 'name', order: 'asc' },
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
    expect(database.insert).toHaveBeenCalledWith(expect.objectContaining({ yearly_summary_id: 3, storage_path: '2026/8.webp' }))
  })
})

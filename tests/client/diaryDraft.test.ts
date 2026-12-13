import { afterEach, expect, it, vi } from 'vitest'
import { discardDiaryUploads, fetchDiaryEntriesWithPagination, saveDiaryDraft, type DiaryDraft } from '@/lib/diaryApi'
import { diaryDate } from '@/lib/diaryDate'

afterEach(() => vi.unstubAllGlobals())

const day = diaryDate('2026-12-13')
const row = { id: 17, date: '2026-12-13', content: 'text', image_paths: [] }
const draft = (): DiaryDraft => ({ original: [], attempted: new Set(), uploaded: new Map() })
const photo = (token: string) => ({ token, file: new File([], 'test.webp'), url: token })

it('resumes a partial upload with the original diary id and the same per-photo token', async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json(row))
    .mockResolvedValueOnce(Response.json({ entry: row, residualPaths: [] }))
  vi.stubGlobal('fetch', request)
  const upload = vi.fn().mockResolvedValueOnce('first').mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('second')
  const edit = draft()
  const save = () => saveDiaryDraft(edit, 'text', '', day, [photo('a'), photo('b')], upload)
  await expect(save()).rejects.toThrow('offline')
  expect(edit.id).toBe(17)
  await save()
  expect(upload.mock.calls.map(call => call[2].token)).toEqual(['a', 'b', 'b'])
  expect(request.mock.calls.map(call => call[0])).toEqual(['/api/diaries', '/api/diaries/17'])
  expect(JSON.parse(request.mock.calls[1][1].body).image_paths).toEqual(['first', 'second'])
})

it('saves removals and final mixed order and returns residual paths', async () => {
  const request = vi.fn().mockResolvedValue(Response.json({ entry: row, residualPaths: ['removed'] }))
  vi.stubGlobal('fetch', request)
  const edit = { ...draft(), id: 17, original: ['a', 'removed', 'b'] }
  const result = await saveDiaryDraft(edit, 'text', '', day, [
    { path: 'b', url: 'preview' }, photo('new'), { path: 'a', url: 'preview' },
  ], async () => 'c')
  expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({
    expected: edit.original, image_paths: ['b', 'c', 'a'], date: '2026-12-13',
  })
  expect(result.residualPaths).toEqual(['removed'])
})

it('discards only uploads attempted by this editor', async () => {
  const request = vi.fn().mockResolvedValue(Response.json({ residualPaths: [] }))
  vi.stubGlobal('fetch', request)
  await discardDiaryUploads({ ...draft(), id: 17, attempted: new Set(['mine']) })
  expect(request).toHaveBeenCalledWith('/api/diaries/17/images', expect.objectContaining({ method: 'DELETE', body: '["mine"]' }))
})

it('propagates cancellation to an obsolete list request', async () => {
  const controller = new AbortController()
  vi.stubGlobal('fetch', vi.fn((_: string, init: RequestInit) => new Promise((_, reject) => {
    init.signal!.addEventListener('abort', () => reject(init.signal!.reason))
  })))
  const pending = fetchDiaryEntriesWithPagination(1, 5, 'old', controller.signal)
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
})

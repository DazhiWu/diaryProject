import { afterEach, expect, it, vi } from 'vitest'
import { generateDiaryTitle, importDiaryTitle, saveDiaryDraft } from '@/lib/diaryApi'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('waits for the interactive limit and automatically resumes', async () => {
  vi.useFakeTimers()
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '60' } }))
    .mockResolvedValueOnce(Response.json({ subtitle: '冬夜' }))
  vi.stubGlobal('fetch', fetch)
  const wait = vi.fn()
  const result = generateDiaryTitle('晚上很冷', new AbortController().signal, wait)
  await vi.advanceTimersByTimeAsync(59_999)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(wait).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(1)
  await expect(result).resolves.toEqual({ subtitle: '冬夜' })
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('does not retry daily quota failures or return an empty title for saving', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ error: '额度不足' }, { status: 429 }))
    .mockResolvedValueOnce(Response.json({ subtitle: ' ' }))
  vi.stubGlobal('fetch', fetch)
  const generate = () => generateDiaryTitle('正文', new AbortController().signal, vi.fn())
  await expect(generate()).rejects.toThrow('额度不足')
  await expect(generate()).rejects.toThrow('标题生成失败')
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('saves a text-only diary with its local date when the title service fails', async () => {
  const date = '2026-12-22'
  const content = '    正文'
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ error: '模型不可用' }, { status: 502 }))
    .mockResolvedValueOnce(Response.json({ id: 17, date, content, subtitle: date, image_paths: [] }))
  vi.stubGlobal('fetch', fetch)
  const title = await importDiaryTitle(content, date, new AbortController().signal, vi.fn())
  expect(title).toEqual({ subtitle: date, usedDate: true })
  await saveDiaryDraft({ original: [], attempted: new Set(), uploaded: new Map() },
    content, title.subtitle, new Date(2026, 11, 22), [])
  expect(fetch.mock.calls.map(call => call[0])).toEqual(['/api/diaries/title', '/api/diaries'])
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({ content, date, subtitle: date, image_paths: [] })
})

it('does not convert a cancelled import into a date title', async () => {
  const controller = new AbortController()
  controller.abort()
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(controller.signal.reason))
  await expect(importDiaryTitle('正文', '2026-12-22', controller.signal, vi.fn())).rejects.toBe(controller.signal.reason)
})

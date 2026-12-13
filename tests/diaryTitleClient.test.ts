import { afterEach, expect, it, vi } from 'vitest'
import { generateDiaryTitle } from '@/lib/diaryApi'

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

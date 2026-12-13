import { expect, it } from 'vitest'
import { collectDiaryPages } from '@/lib/server/diaryPages'

it.each([true, false])('reads beyond short pages with a stable date cursor, ascending=%s', async ascending => {
  const rows = Array.from({ length: 1201 }, (_, i) => ({ date: new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0, 10) }))
  if (!ascending) rows.reverse()
  const result = await collectDiaryPages(async cursor => {
    const rest = rows.slice(rows.findIndex(row => row.date === cursor) + 1)
    return { data: rest.slice(0, 73), count: rest.length, error: null }
  }, ascending)
  expect(result).toEqual(rows)
})

it('rejects incomplete exports', async () => {
  await expect(collectDiaryPages(async () => ({ data: [], count: 2, error: null }), true)).rejects.toThrow()
})

import { describe, expect, it } from 'vitest'
import { parseDiaryText } from '@/lib/diaryImport'

const today = new Date(2026, 11, 13)

describe('diary text import', () => {
  it('removes the wrapper and leading reminder while keeping paragraph spacing', () => {
    const text = ['“【致致日记2026.12.11】', '（前排提醒：仅以致致本人视角记录）', '', '  明早汇报。', '', '晚上很冷。”'].join('\\\r\n')
    expect(parseDiaryText(text, today)).toEqual([
      { date: '2026-12-11', content: '    明早汇报。\n\n    晚上很冷。' },
    ])
  })

  it('keeps source order, leap dates and reminders within the body', () => {
    expect(parseDiaryText('【致致日记2026.1.2】\n正文\n（前排提醒：保留）\n【致致日记2024.2.29】\n第二篇', today)).toEqual([
      { date: '2026-01-02', content: '    正文\n    （前排提醒：保留）' },
      { date: '2024-02-29', content: '    第二篇' },
    ])
  })

  it.each(['无日期', '【致致日记2026.2.29】\n正文', '【致致日记2026.12.14】\n正文',
    '【致致日记2026.1.1】\n（前排提醒：空）', '【致致日记2026.1.1】\na\n【致致日记2026.01.01】\nb',
    '【致致日记2026.1.1】\na\n【致致日记日期错误】\nb'])('rejects invalid input %#', text => {
    expect(() => parseDiaryText(text, today)).toThrow()
  })
})

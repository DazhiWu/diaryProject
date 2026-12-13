import { localDateInputValue } from '@/lib/dateInput'
import { diaryDate } from '@/lib/diaryDate'

export type ImportedDiary = { date: string; content: string }

export function parseDiaryText(text: string, today = new Date()): ImportedDiary[] {
  const entries: ImportedDiary[] = []
  const dates = new Set<string>()
  let lines: string[] = []
  let date = ''
  let firstLine = true

  function finishEntry() {
    if (!date) return
    const body = lines.join('\n').trim()
    if (!body) throw new Error(`${date} 缺少正文`)
    const content = body.split('\n').map(line => line ? '    ' + line : '').join('\n')
    entries.push({ date, content })
  }

  const trimmed = text.trim()
  const source = trimmed.startsWith('“【致致日记') && trimmed.endsWith('”') ? trimmed.slice(1, -1) : trimmed
  const escapedBreaks = /^【致致日记[^\n]*】\\\r?\n/.test(source)
  for (const raw of source.split(/\r\n?|\n/)) {
    const line = escapedBreaks ? raw.trim().replace(/\\$/, '').trimEnd() : raw.trim()
    if (/^【致致日记/.test(line)) {
      finishEntry()
      const match = line.match(/^【致致日记\s*(\d{4})\.(\d{1,2})\.(\d{1,2})】$/)
      if (!match) throw new Error('请检查日期格式，例如【致致日记2026.12.11】')
      date = [match[1], match[2].padStart(2, '0'), match[3].padStart(2, '0')].join('-')
      if (localDateInputValue(diaryDate(date)) !== date || date > localDateInputValue(today)) {
        throw new Error(`请检查日期 ${date}，日期须有效且不能晚于今天`)
      }
      if (dates.has(date)) throw new Error(`${date} 重复出现，请检查分篇`)
      dates.add(date)
      lines = []
      firstLine = true
    } else if (line && !date) {
      throw new Error('请用单独一行【致致日记2026.12.11】作为每篇的开头')
    } else if (line && firstLine) {
      firstLine = false
      if (!/^[（(]前排提醒[：:].*[）)]$/.test(line)) lines.push(line)
    } else {
      lines.push(line)
    }
  }
  finishEntry()
  if (!entries.length) throw new Error('请先输入日记')
  return entries
}

export type EventRange = { start: string; end: string }

function nextDay(date: string) {
  const day = new Date(date + 'T00:00:00Z')
  day.setUTCDate(day.getUTCDate() + 1)
  return day.toISOString().slice(0, 10)
}

export function expandRanges(ranges: EventRange[]) {
  const dates = new Set<string>()
  for (const { start, end } of ranges) {
    for (let day = start; day <= (end || start); day = nextDay(day)) {
      dates.add(day)
      if (day === end || !end) break
    }
  }
  return [...dates].sort()
}

export function eventRanges(event: { startDate: string; endDate: string; dates?: string[] }) {
  if (!event.dates?.length) return [{ start: event.startDate, end: event.endDate }]
  const ranges: EventRange[] = []
  for (const day of event.dates) {
    const last = ranges.at(-1)
    if (last && nextDay(last.end) === day) last.end = day
    else ranges.push({ start: day, end: day })
  }
  return ranges
}

function monthDay(year: string, text: string) {
  const match = /^(\d{1,2})\.(\d{1,2})$/.exec(text)
  if (!match) return null
  const iso = [year, match[1].padStart(2, '0'), match[2].padStart(2, '0')].join('-')
  const date = new Date(iso + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null
}

export function parseEventDates(year: string, input: string) {
  const parts = input.normalize('NFKC').replace(/\s*[-–—~至]\s*/g, '-').split(/[\s,、;]+/).filter(Boolean)
  const ranges: EventRange[] = []
  for (const part of parts) {
    const [from, to = from, extra] = part.split('-')
    const start = monthDay(year, from)
    const end = monthDay(year, to)
    if (!start || !end || extra !== undefined) {
      return { dates: [], error: `请检查「${part}」，填写 ${year} 年的有效月日，如 1.5 或 1.5-1.7。` }
    }
    if (end < start) return { dates: [], error: `「${part}」的结束日期早于开始日期。` }
    ranges.push({ start, end })
  }
  return { dates: expandRanges(ranges), error: '' }
}

export function formatEventDates(dates: string[]) {
  const short = (date: string) => Number(date.slice(5, 7)) + '.' + Number(date.slice(8))
  if (!dates.length) return ''
  return eventRanges({ dates, startDate: dates[0], endDate: dates[dates.length - 1] })
    .map(({ start, end }) => start === end ? short(start) : short(start) + '-' + short(end))
    .join(' ')
}

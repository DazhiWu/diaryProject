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

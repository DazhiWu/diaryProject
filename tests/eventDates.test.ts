import { expect, it } from 'vitest'
import { eventRanges, expandRanges, formatEventDates, parseEventDates } from '@/lib/eventDates'

it('merges overlaps and adjacent days across leap day without filling gaps', () => {
  const dates = expandRanges([
    { start: '2024-03-04', end: '' },
    { start: '2024-02-28', end: '2024-02-29' },
    { start: '2024-02-29', end: '2024-03-01' },
  ])
  expect(dates).toEqual(['2024-02-28', '2024-02-29', '2024-03-01', '2024-03-04'])
  expect(eventRanges({ startDate: dates[0], endDate: dates[3], dates })).toEqual([
    { start: '2024-02-28', end: '2024-03-01' },
    { start: '2024-03-04', end: '2024-03-04' },
  ])
})

it('keeps old inclusive date ranges', () => {
  expect(expandRanges(eventRanges({ startDate: '2025-12-30', endDate: '2025-12-31' })))
    .toEqual(['2025-12-30', '2025-12-31'])
})

it('uses the selected year and restores editable month-day ranges', () => {
  const { dates } = parseEventDates('2025', '1.1 1.2 1.5-1.7')
  expect(dates).toEqual(['2025-01-01', '2025-01-02', '2025-01-05', '2025-01-06', '2025-01-07'])
  expect(parseEventDates('2025', formatEventDates(dates)).dates).toEqual(dates)
})

it('accepts Chinese separators and inclusive ranges across months', () => {
  const { dates } = parseEventDates('2026', '2.3，3.4，4.5-6.1')
  expect(dates).toHaveLength(60)
  expect(formatEventDates(dates)).toBe('2.3 3.4 4.5-6.1')
})

it('handles pasted dates, overlaps and leap years', () => {
  expect(formatEventDates(parseEventDates('2024', '２．２９, 2.28 - 3.1\n3.1').dates)).toBe('2.28-3.1')
})

it.each(['2.29', '4.31', '0.1', '1.3-1.1', '1.1-', '1.2-1.3-1.4', 'abc'])('rejects the entire input if it contains %s', part => {
  const result = parseEventDates('2026', '1.1 ' + part)
  expect(result.error).toContain(part)
  expect(result.dates).toEqual([])
})

import { expect, it } from 'vitest'
import { eventRanges, expandRanges } from '@/lib/eventDates'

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

import { expect, it } from 'vitest'
import { diaryDate, diaryYears } from '@/lib/diaryDate'
import { localDateInputValue } from '@/lib/dateInput'

it('round trips calendar selections and local dates before 8am', () => {
  expect(localDateInputValue(new Date(2026, 11, 13, 1))).toBe('2026-12-13')
  expect(localDateInputValue(diaryDate('2024-02-29'))).toBe('2024-02-29')
  expect(diaryYears(2027)).toEqual([2024, 2025, 2026, 2027])
})

export function diaryDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function diaryYears(current = new Date().getFullYear()) {
  return Array.from({ length: Math.max(1, current - 2024 + 1) }, (_, index) => 2024 + index)
}

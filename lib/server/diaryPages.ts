import 'server-only'
import { getSupabaseAdmin } from './supabaseAdmin'
import type { DiaryRow } from './diaryAccess'

type Page<T> = { data: T[] | null; count: number | null; error: unknown }

// The unique diary date is the cursor. A short response may reflect the
// configured PostgREST row cap, so stop only at the verified total.
export async function collectDiaryPages<T extends { date: string }>(
  fetchPage: (cursor?: string) => PromiseLike<Page<T>>,
  ascending: boolean,
) {
  const rows: T[] = []
  let total: number | undefined
  let cursor: string | undefined
  do {
    const { data, count, error } = await fetchPage(cursor)
    if (error || !data || count == null || count < data.length || (count && !data.length)) {
      throw new Error('Incomplete diary page')
    }
    total ??= count
    if (rows.length + count !== total) throw new Error('Diary count changed during read')
    for (const row of data) {
      if (cursor && (ascending ? row.date <= cursor : row.date >= cursor)) throw new Error('Invalid diary cursor')
      rows.push(row)
      cursor = row.date
    }
  } while (rows.length < total)
  return rows
}

type CalendarRow = Pick<DiaryRow, 'id' | 'date' | 'subtitle'>
type ExportRow = Pick<DiaryRow, 'date' | 'content'>
type Options = { ids?: number[]; start?: string; end?: string }

export function readDiaryPages(mode: 'calendar', options: Options): Promise<CalendarRow[]>
export function readDiaryPages(mode: 'export', options: Options): Promise<ExportRow[]>
export function readDiaryPages(mode: 'full', options: Options): Promise<DiaryRow[]>
export async function readDiaryPages(mode: 'calendar' | 'export' | 'full', options: Options) {
  if (options.ids?.length === 0) return []
  const db = await getSupabaseAdmin()
  const ascending = !!options.start
  const fields = {
    calendar: 'id,date,subtitle',
    export: 'date,content',
    full: 'id,date,subtitle,content,image_paths,modifiedAt,created_at',
  } as const
  return collectDiaryPages(cursor => {
    let query = db.from('diaryContent').select(fields[mode], { count: 'exact' })
    if (options.ids) query = query.in('id', options.ids)
    if (options.start) query = query.gte('date', options.start)
    if (options.end) query = query.lte('date', options.end)
    if (cursor) query = ascending ? query.gt('date', cursor) : query.lt('date', cursor)
    return query.order('date', { ascending }).limit(mode === 'calendar' ? 500 : 100)
      .overrideTypes<(CalendarRow | ExportRow | DiaryRow)[], { merge: false }>()
  }, ascending)
}

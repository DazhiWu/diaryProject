import 'server-only'

import { yearlyImagePath } from '@/lib/server/mediaMutations'
import { DIARY_BUCKET, parseDiaryImagePath, YEARLY_BUCKET } from '@/lib/server/pathRules'
import { HttpError } from '@/lib/server/session'
import { getSupabaseAdmin } from '@/lib/server/supabaseAdmin'
import { yearlySummaryId } from '@/lib/server/yearlyOwnership'

export function yearlyDiaryPhotoDate(year: string, path: string): string {
  const { date } = parseDiaryImagePath(path)
  if (date.slice(0, 4) !== year) throw new HttpError(400, 'Image must belong to the selected year')
  return date
}

export async function createYearlyImage(year: string, source: File | string) {
  if (typeof source === 'string') yearlyDiaryPhotoDate(year, source)
  const supabase = await getSupabaseAdmin()
  const summaryId = await yearlySummaryId(supabase, year, { create: true })
  const { data: sequence, error: sequenceError } = await supabase.rpc('reserve_yearly_image_sequence', { p_summary_id: summaryId })
  if (sequenceError || !Number.isSafeInteger(sequence) || sequence < 1) throw new Error('Yearly image sequence reservation failed')

  const path = yearlyImagePath(year, sequence)
  const destination = supabase.storage.from(YEARLY_BUCKET)
  const { error } = typeof source === 'string'
    ? await supabase.storage.from(DIARY_BUCKET).copy(source, path, { destinationBucket: YEARLY_BUCKET })
    : await destination.upload(path, source, { cacheControl: '3600', contentType: 'image/webp', upsert: false })
  if (error) throw new Error('Yearly image storage write failed')

  const inserted = await supabase.from('yearly_images')
    .insert({ yearly_summary_id: summaryId, storage_path: path, alt: `Yearly image ${sequence}` })
    .select('id, updated_at')
    .single()
  if (inserted.error) {
    const removed = await destination.remove([path]).catch(() => null)
    return { ok: false as const, residualPaths: removed && !removed.error ? [] : [path] }
  }

  return { ok: true as const, id: inserted.data.id, path, updatedAt: inserted.data.updated_at }
}

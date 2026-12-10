import 'server-only'

import { yearlyImagePath } from '@/lib/server/mediaMutations'
import { parseDiaryImagePath, YEARLY_BUCKET } from '@/lib/server/pathRules'
import { HttpError } from '@/lib/server/session'
import { getSupabaseAdmin } from '@/lib/server/supabaseAdmin'
import { yearlySummaryId } from '@/lib/server/yearlyOwnership'

export function yearlyDiaryPhotoDate(year: string, path: string): string {
  const { date } = parseDiaryImagePath(path)
  if (date.slice(0, 4) !== year) throw new HttpError(400, 'Image must belong to the selected year')
  return date
}

export async function createYearlyImage(
  year: string,
  file: File,
  metadata: { photoDate?: string; sourcePath?: string; uploadToken?: string } = {},
) {
  const supabase = await getSupabaseAdmin()
  const summaryId = await yearlySummaryId(supabase, year, { create: true })
  const key = metadata.sourcePath ? 'source_diary_path' : 'upload_token'
  const value = metadata.sourcePath ?? metadata.uploadToken

  async function existingImage() {
    if (!value) return null
    const { data, error } = await supabase.from('yearly_images').select('id,storage_path,updated_at')
      .eq('yearly_summary_id', summaryId).eq(key, value).maybeSingle()
    if (error) throw new Error('Yearly image lookup failed')
    return data && { ok: true as const, id: data.id, path: data.storage_path, updatedAt: data.updated_at }
  }

  const existing = await existingImage()
  if (existing) return existing
  const { data: sequence, error: sequenceError } = await supabase.rpc('reserve_yearly_image_sequence', { p_summary_id: summaryId })
  if (sequenceError || !Number.isSafeInteger(sequence) || sequence < 1) throw new Error('Yearly image sequence reservation failed')

  const path = yearlyImagePath(year, sequence)
  const destination = supabase.storage.from(YEARLY_BUCKET)
  const { error } = await destination.upload(path, file, { cacheControl: '3600', contentType: 'image/webp', upsert: false })
  if (error) throw new Error('Yearly image storage write failed')

  const inserted = await supabase.from('yearly_images')
    .insert({
      yearly_summary_id: summaryId, storage_path: path, alt: `Yearly image ${sequence}`,
      photo_date: metadata.photoDate ?? null, source_diary_path: metadata.sourcePath ?? null, upload_token: metadata.uploadToken ?? null,
    })
    .select('id, updated_at')
    .single()
  if (inserted.error) {
    const removed = await destination.remove([path]).catch(() => null)
    if (removed && !removed.error && inserted.error.code === '23505') {
      const winner = await existingImage()
      if (winner) return winner
    }
    return { ok: false as const, residualPaths: removed && !removed.error ? [] : [path] }
  }

  return { ok: true as const, id: inserted.data.id, path, updatedAt: inserted.data.updated_at }
}

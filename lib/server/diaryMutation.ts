import 'server-only'

import { createSupabaseUploadStore, DIARY_BUCKET, type UploadStore } from './mediaMutations'
import { HttpError } from './session'
import { getSupabaseAdmin } from './supabaseAdmin'
import type { DiaryRow } from './diaryAccess'

export async function cleanDiaryImages(paths: string[], storage: Pick<UploadStore, 'remove'>) {
  const residualPaths: string[] = []
  for (const path of paths) {
    try {
      await storage.remove(DIARY_BUCKET, path)
    } catch {
      residualPaths.push(path)
    }
  }
  return residualPaths
}

export async function mutateDiary(id: number, values: Partial<DiaryRow> | { discard: string[] } | null, expected: string[] | null) {
  const db = await getSupabaseAdmin()
  const { data, error } = await db.rpc('save_diary_media', {
    p_id: id, p_expected: expected, p_values: values,
  })
  if (error?.code === '40001') throw new HttpError(409, '照片已变更，请重新加载日记')
  if (error?.code === '23505') throw new HttpError(409, '该日期已有日记')
  if (error) throw new HttpError(500, '日记保存失败')
  if (!data) throw new HttpError(404, '日记不存在')
  const residualPaths = await cleanDiaryImages(data.removed, await createSupabaseUploadStore())
  return { entry: data.entry as DiaryRow | undefined, residualPaths }
}

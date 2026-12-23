import { diaryDate } from '@/lib/diaryDate'
import { localDateInputValue } from '@/lib/dateInput'
import { compressImage } from './imageHandler'

// 健康状况类型定义
export type HealthCondition = {
  id: string
  condition: string
  startDate: Date
  endDate: Date
  color: string
  created_at?: Date
}

export type HealthConditionResponse = {
  id: string
  condition: string
  startDate: string
  endDate: string
  color: string
  created_at: string
}

// `/api/health` maps database snake_case dates to the browser-facing camelCase contract.
function convertHealthConditionFromResponse(item: HealthConditionResponse): HealthCondition {
  return {
    id: item.id,
    condition: item.condition,
    startDate: new Date(item.startDate),
    endDate: new Date(item.endDate),
    color: item.color,
    created_at: new Date(item.created_at)
  }
}

// 获取所有健康状况
export async function fetchHealthConditions(): Promise<HealthCondition[]> {
  try {
    const response = await fetch('/api/health')
    if (response.status === 401 || response.status === 403) return []
    if (!response.ok) throw new Error('Health request failed')
    return (await response.json() as HealthConditionResponse[]).map(convertHealthConditionFromResponse)
  } catch (error) {
    console.error('Failed to fetch health conditions:', error)
    return []
  }
}

// 添加健康状况
export async function insertHealthCondition(condition: Omit<HealthCondition, 'id' | 'created_at'>): Promise<HealthCondition> {
  try {
    const response = await fetch('/api/health', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...condition, startDate: condition.startDate.toISOString().slice(0, 10), endDate: condition.endDate.toISOString().slice(0, 10) }) })
    if (!response.ok) throw new Error('Health request failed')
    return convertHealthConditionFromResponse(await response.json())
  } catch (error) {
    console.error('Failed to insert health condition:', error)
    throw error
  }
}

// 更新健康状况
export async function updateHealthCondition(id: string, condition: Omit<HealthCondition, 'id' | 'created_at'>): Promise<HealthCondition> {
  try {
    const response = await fetch(`/api/health/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...condition, startDate: condition.startDate.toISOString().slice(0, 10), endDate: condition.endDate.toISOString().slice(0, 10) }) })
    if (!response.ok) throw new Error('Health request failed')
    return convertHealthConditionFromResponse(await response.json())
  } catch (error) {
    console.error('Failed to update health condition:', error)
    throw error
  }
}

// 删除健康状况
export async function deleteHealthCondition(id: string): Promise<void> {
  try {
    const response = await fetch(`/api/health/${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (!response.ok) throw new Error('Health request failed')
  } catch (error) {
    console.error('Failed to delete health condition:', error)
    throw error
  }
}

export type DiaryEntry = {
  id: number
  date: Date
  subtitle?: string | null
  content: string
  images?: string[] | null
  modifiedAt?: Date | null
  created_at?: Date
}

export type SupabaseDiaryEntry = {
  id: number
  date: string
  subtitle?: string | null
  content: string
  image_paths?: string[] | null
  modifiedAt?: string | null
  created_at?: string
}

type DiaryApiRow = SupabaseDiaryEntry

async function requestDiaryApi<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init)
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null
    if (response.status === 409 && path === '/api/diaries' && init?.method === 'POST') {
      throw new Error('该日期已有日记，请在列表中编辑已有记录，或检查输入日期')
    }
    if (response.status === 401 || response.status === 403) throw new Error('请检查管理员登录状态和访问权限')
    if (response.status === 413) throw new Error('提交内容过大，请缩短正文或减小照片后重试')
    if (response.status >= 500 && (!body?.error || body.error === 'Diary request failed')) throw new Error('日记服务暂时不可用，请稍后重试')
    throw new Error(body?.error ?? `日记请求失败（HTTP ${response.status}）`)
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>
}

function convertFromSupabase(entry: SupabaseDiaryEntry): DiaryEntry {
  return {
    id: entry.id,
    date: diaryDate(entry.date),
    subtitle: entry.subtitle,
    content: entry.content,
    images: entry.image_paths,
    modifiedAt: entry.modifiedAt ? new Date(entry.modifiedAt) : null,
    created_at: entry.created_at ? new Date(entry.created_at) : undefined,
  }
}

function convertToSupabase(entry: Partial<DiaryEntry>): Partial<SupabaseDiaryEntry> {
  const result: Partial<SupabaseDiaryEntry> = {};
  
  // 只有在entry.date存在时才生成date字段，避免在更新操作中意外更改日期
  if (entry.date) {
    result.date = localDateInputValue(entry.date);
  }
  
  result.subtitle = entry.subtitle;
  result.content = entry.content;
  result.image_paths = entry.images || null;
  
  // Only include modifiedAt if it's provided
  if (entry.modifiedAt) {
    result.modifiedAt = entry.modifiedAt.toISOString();
  }
  
  return result;
}

// 获取日历视图所需的关键字段（包含subtitle以支持标题检测）
export async function fetchCalendarEntries(): Promise<{id: number; date: Date; subtitle?: string | null}[]> {
  const entries = await requestDiaryApi<Array<{ id: number; date: string; subtitle?: string | null }>>('/api/diaries/calendar')
  return entries.map((entry) => ({ ...entry, date: diaryDate(entry.date) }))
}

// 根据日期查询完整的日记条目
export async function fetchDiaryEntryByDate(date: Date): Promise<DiaryEntry | null> {
  try { return convertFromSupabase(await requestDiaryApi<DiaryApiRow>(`/api/diaries?date=${encodeURIComponent(localDateInputValue(date))}`)) } catch { return null }
}

export async function fetchDiaryEntryById(id: number): Promise<DiaryEntry> {
  return convertFromSupabase(await requestDiaryApi<DiaryApiRow>(`/api/diaries/${id}`))
}

/**
 * 分页获取日记条目
 * @param page 页码（从1开始）
 * @param pageSize 每页条目数
 * @param searchQuery 可选的搜索关键词
 * @returns 分页数据对象，包含数据列表和总数
 */
export async function fetchDiaryEntriesWithPagination(
  page: number = 1,
  pageSize: number = 10,
  searchQuery?: string,
  signal?: AbortSignal,
): Promise<{ entries: DiaryEntry[], totalCount: number }> {
  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  if (searchQuery?.trim()) query.set('search', searchQuery.trim())
  const result = await requestDiaryApi<{ entries: DiaryApiRow[]; totalCount: number }>(`/api/diaries?${query}`, { signal })
  return { entries: result.entries.map(convertFromSupabase), totalCount: result.totalCount }
}

export type DiaryPhoto = { url: string; path: string } | { url: string; file: File; token: string }
export type DiaryDraft = {
  id?: number
  original: string[]
  attempted: Set<string>
  uploaded: Map<string, string>
}

export function deleteDiaryEntry(id: number) {
  return requestDiaryApi<{ residualPaths: string[] }>(`/api/diaries/${id}`, { method: 'DELETE' })
}

async function uploadPhoto(id: number, date: string, photo: Extract<DiaryPhoto, { file: File }>) {
  const form = new FormData()
  form.set('token', photo.token)
  form.set('date', date)
  form.set('file', await compressImage(photo.file))
  const { path } = await requestDiaryApi<{ path: string }>(`/api/diaries/${id}/images`, { method: 'POST', body: form })
  return path
}

export async function saveDiaryDraft(
  draft: DiaryDraft, content: string, subtitle: string, date: Date, photos: DiaryPhoto[],
  upload = uploadPhoto,
) {
  const headers = { 'Content-Type': 'application/json' }
  const values = convertToSupabase({ date, content, subtitle, images: [] })
  if (!draft.id) {
    const row = await requestDiaryApi<DiaryApiRow>('/api/diaries', {
      method: 'POST', headers, body: JSON.stringify(values),
    })
    draft.id = row.id
    if (!photos.length) return { entry: convertFromSupabase(row), residualPaths: [] }
  }
  const paths: string[] = []
  for (const photo of photos) {
    if ('path' in photo) {
      paths.push(photo.path)
      continue
    }
    draft.attempted.add(photo.token)
    const path = draft.uploaded.get(photo.token) ?? await upload(draft.id, localDateInputValue(date), photo)
    draft.uploaded.set(photo.token, path)
    paths.push(path)
  }
  const result = await requestDiaryApi<{ entry: DiaryApiRow; residualPaths: string[] }>(`/api/diaries/${draft.id}`, {
    method: 'PATCH', headers,
    body: JSON.stringify({ ...values, image_paths: paths, expected: draft.original, staged: [...draft.attempted] }),
  })
  return { entry: convertFromSupabase(result.entry), residualPaths: result.residualPaths }
}

export async function discardDiaryUploads(draft: DiaryDraft) {
  if (!draft.id || !draft.attempted.size) return []
  const result = await requestDiaryApi<{ residualPaths: string[] }>(`/api/diaries/${draft.id}/images`, {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([...draft.attempted]),
  })
  return result.residualPaths
}

export async function generateDiaryTitle(content: string, signal: AbortSignal, onWait: () => void) {
  const request = () => fetch('/api/diaries/title', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
    signal,
  })
  let response = await request()
  // Only the interactive limiter supplies Retry-After. Never retry daily quota errors.
  if (response.status === 429 && response.headers.has('Retry-After')) {
    onWait()
    await new Promise<void>((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer)
        reject(signal.reason)
      }
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', abort)
        resolve()
      }, 60_000)
      signal.addEventListener('abort', abort, { once: true })
    })
    response = await request()
  }
  const body = await response.json() as { subtitle?: string; error?: string }
  if (!response.ok || !body.subtitle?.trim()) throw new Error(body.error ?? '标题生成失败')
  return { subtitle: body.subtitle }
}

export async function importDiaryTitle(content: string, date: string, signal: AbortSignal, onWait: () => void) {
  try {
    const { subtitle } = await generateDiaryTitle(content, signal, onWait)
    return { subtitle, usedDate: false }
  } catch (error) {
    if (signal.aborted) throw error
    // A failed analysis should never prevent the separate, authorized diary write.
    return { subtitle: date, usedDate: true }
  }
}

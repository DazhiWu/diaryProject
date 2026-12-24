import { compressImage, stampPhotoDate } from './imageHandler'

export interface ImportantEvent { id: string | number; startDate: string; endDate: string; dates?: string[]; photoPaths?: string[]; photoUrls?: string[]; description: string }
export interface AIAnalysisOpinion { id: string | number; content: string; analysis: string; created_at?: string }
export interface AIAnalysisSection { id: string | number; title: string; content: string; opinions: AIAnalysisOpinion[]; created_at?: string }
export interface InvestmentImage { id: string | number; url: string; alt: string; path: string }
export interface YearlySummary { year: string; importantEvents: ImportantEvent[]; aiAnalyses: AIAnalysisSection[]; investmentImages: InvestmentImage[] }
export interface DiaryPhoto { path: string; date: string; url: string }
export interface ManagedYearlyImage extends InvestmentImage { date: string | null; sourcePath: string | null }


async function request<T>(path: string, init?: RequestInit): Promise<T> { const response = await fetch(path, init); if (!response.ok) { const body = await response.json().catch(() => null) as { error?: string } | null; throw new Error(body?.error ?? 'Yearly summary request failed') }; return response.status === 204 ? undefined as T : response.json() as Promise<T> }
export function fetchEventPhotos(year: string, dates: string[], signal: AbortSignal) {
  return request<string[]>(`/api/yearly-summaries/${year}`, {
    signal, method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'event.photos', dates }),
  })
}

export async function fetchYearlySummary(year: string): Promise<YearlySummary | null> { return request(`/api/yearly-summaries/${encodeURIComponent(year)}`) }
export async function addImportantEvent(year: string, event: Omit<ImportantEvent, 'id'>): Promise<ImportantEvent> { return request(`/api/yearly-summaries/${encodeURIComponent(year)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'event.create', event }) }) }
export async function updateImportantEvent(id: number, event: Omit<ImportantEvent, 'id'>, year = new Date().getFullYear().toString()): Promise<ImportantEvent> { return request(`/api/yearly-summaries/${year}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'event', id, value: event }) }) }
export async function deleteImportantEvent(id: number, year = new Date().getFullYear().toString()): Promise<void> { await request(`/api/yearly-summaries/${year}?kind=event&id=${id}`, { method: 'DELETE' }) }
export async function deleteAIAnalysisSection(id: number, year = new Date().getFullYear().toString()): Promise<void> { await request(`/api/yearly-summaries/${year}?kind=section&id=${id}`, { method: 'DELETE' }) }
async function saveInvestmentImage(url: string, options: RequestInit): Promise<InvestmentImage> {
  const { id, path, updatedAt } = await request<{ id: string | number; path: string; updatedAt?: string }>(url, options)
  return {
    id, path, alt: `Yearly image ${id}`,
    url: `/api/media/yearly?path=${encodeURIComponent(path)}&v=${encodeURIComponent(updatedAt ?? '')}`,
  }
}

export async function addInvestmentImage(year: string, file: File, date?: string, uploadToken?: string): Promise<InvestmentImage> {
  const form = new FormData()
  form.set('file', date ? await stampPhotoDate(file, date) : await compressImage(file))
  if (date) form.set('date', date)
  if (uploadToken) form.set('uploadToken', uploadToken)
  return saveInvestmentImage(`/api/yearly-summaries/${year}/images`, { method: 'POST', body: form })
}

export async function fetchYearlyDiaryPhotos(year: string, signal: AbortSignal): Promise<DiaryPhoto[]> {
  return request(`/api/yearly-summaries/${year}/images/diary`, { signal })
}

export async function fetchManagedYearlyPhotos(year: string): Promise<ManagedYearlyImage[]> {
  return request(`/api/yearly-summaries/${year}/images`)
}

export async function deleteInvestmentImage(year: string, id: number | string): Promise<{ databaseDeleted: boolean; storageDeleted: boolean; residualPaths: string[] }> {
  const result = await request<{ databaseDeleted: boolean; storageDeleted: boolean; residualPaths: string[] }>(
    `/api/yearly-summaries/${year}/images/${id}`, { method: 'DELETE' },
  )
  return result
}

export async function importYearlyDiaryPhoto(year: string, photo: DiaryPhoto): Promise<InvestmentImage> {
  const source = await fetch(photo.url)
  if (!source.ok) throw new Error('无法读取日记图片')
  const file = new File([await source.blob()], `${photo.date}.webp`, { type: 'image/webp' })
  const form = new FormData()
  form.set('path', photo.path)
  form.set('file', await stampPhotoDate(file, photo.date))
  return saveInvestmentImage(`/api/yearly-summaries/${year}/images/diary`, {
    method: 'POST', body: form,
  })
}

export async function saveYearlyAnalysis(year: string, id: number | null, form: {
  title: string; content: string; opinions: { content: string; analysis: string }[]
}): Promise<AIAnalysisSection> {
  const opinions = form.opinions.filter(item => item.content.trim() || item.analysis.trim())
    .map(({ content, analysis }) => ({ content, analysis }))
  return request(`/api/yearly-summaries/${year}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'analysis.save', id, section: { title: form.title, content: form.content }, opinions }),
  })
}

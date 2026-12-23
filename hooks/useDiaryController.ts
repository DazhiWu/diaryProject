"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { useAuth } from '@/hooks/useAuth'
import { diaryNeighbors, entriesVisibleForNavigation } from '@/lib/diaryNavigation'
import {
  deleteDiaryEntry,
  fetchCalendarEntries,
  fetchDiaryEntriesWithPagination,
  fetchDiaryEntryByDate,
  fetchDiaryEntryById,
  saveDiaryDraft,
  type DiaryDraft,
  type DiaryPhoto,
  type DiaryEntry,
} from '@/lib/diaryApi'

export type DiaryView = 'list' | 'calendar' | 'new' | 'detail' | 'edit' | 'download' | 'yearly-summary' | 'message-board' | 'anonymous-message-board' | 'knowledge'
export type Entry = { id: number; date: Date; subtitle: string; content: string; images: string[]; imagePaths: string[]; modifiedAt: Date | null | undefined }

const entriesPerPage = 5
const minimumCalendarDate = new Date(2024, 10, 1)

function diaryImageUrls(paths: string[] | null | undefined, modifiedAt: Date | null | undefined): string[] {
  const version = modifiedAt?.toISOString() ?? ''
  return (paths ?? []).map((path) => `/api/media/diary?path=${encodeURIComponent(path)}&v=${encodeURIComponent(version)}`)
}

export function convertToEntry(entry: DiaryEntry): Entry {
  const imagePaths = entry.images ?? []
  return { id: entry.id, date: entry.date, subtitle: entry.subtitle || `日记 ${entry.date.toLocaleDateString()}`, content: entry.content, images: diaryImageUrls(imagePaths, entry.modifiedAt), imagePaths, modifiedAt: entry.modifiedAt }
}

export function useDiaryController() {
  const auth = useAuth()
  const isGuest = !auth.isAuthenticated
  const authReady = !auth.isLoading
  const [entries, setEntries] = useState<Entry[]>([])
  const [allEntries, setAllEntries] = useState<Entry[]>([])
  const [totalEntriesCount, setTotalEntriesCount] = useState(0)
  const [view, setView] = useState<DiaryView>('list')
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('')
  const [selectedDate, setSelectedDate] = useState<Date | null>(null)
  const [selectedEntry, setSelectedEntry] = useState<Entry | null>(null)
  const [loading, setLoading] = useState(false)
  const [listLoading, setListLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const calendarRequest = useRef(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [currentCalendarDate, setCurrentCalendarDate] = useState(new Date() >= minimumCalendarDate ? new Date() : minimumCalendarDate)

  const loadEntries = useCallback(async (signal: AbortSignal) => {
    setListLoading(true)
    try {
      const result = await fetchDiaryEntriesWithPagination(isGuest ? 1 : currentPage, isGuest ? 5 : entriesPerPage, debouncedSearchQuery, signal)
      if (signal.aborted) return
      setEntries(result.entries.map(convertToEntry))
      setTotalEntriesCount(isGuest ? Math.min(5, result.totalCount) : result.totalCount)
      if (!isGuest && currentPage > 1 && !result.entries.length) setCurrentPage(Math.max(1, Math.ceil(result.totalCount / entriesPerPage)))
    } catch (error) {
      if (signal.aborted) return
      console.error('Failed to load entries:', error)
      setEntries([])
      setTotalEntriesCount(0)
      toast.error('无法加载日记，请检查网络连接')
    } finally { if (!signal.aborted) setListLoading(false) }
  }, [currentPage, debouncedSearchQuery, isGuest])

  const loadCalendarEntries = useCallback(async () => {
    const request = ++calendarRequest.current
    try {
      const calendar = await fetchCalendarEntries()
      if (request !== calendarRequest.current) return
      setAllEntries(calendar.map((item) => ({ id: item.id, date: item.date, subtitle: item.subtitle || `日记 ${item.date.toLocaleDateString()}`, content: '', images: [], imagePaths: [], modifiedAt: new Date() })))
    } catch {
      if (request !== calendarRequest.current) return
      toast.error('日历加载失败，请刷新重试')
    }
  }, [])

  useEffect(() => {
    if (searchQuery === debouncedSearchQuery) return
    const timer = setTimeout(() => {
      setCurrentPage(1)
      setDebouncedSearchQuery(searchQuery)
    }, 500)
    return () => clearTimeout(timer)
  }, [searchQuery, debouncedSearchQuery])

  useEffect(() => {
    if (view !== 'list' || !authReady) return
    const controller = new AbortController()
    void loadEntries(controller.signal)
    return () => controller.abort()
  }, [view, authReady, loadEntries, revision])

  useEffect(() => {
    if (authReady) void loadCalendarEntries()
  }, [authReady, isGuest, loadCalendarEntries])

  function reportCleanup(paths: string[]) {
    if (paths.length) toast.warning(`数据库已更新，但照片清理未完成：${paths.join('、')}`, { duration: Infinity })
  }

  async function saveEntry(content: string, subtitle: string, date: Date, photos: DiaryPhoto[], draft: DiaryDraft, hasNext = false) {
    const creating = view === 'new'
    try {
      const title = subtitle || date.toLocaleString('en-US', {
        month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
      })
      const result = await saveDiaryDraft(draft, content, creating ? title : subtitle, date, photos)
      const saved = convertToEntry(result.entry)
      reportCleanup(result.residualPaths)
      if (creating) {
        setCurrentPage(1)
        setSelectedDate(null)
        if (!hasNext) setView('list')
      } else {
        setSelectedEntry(saved)
        setView('detail')
      }
      if (!hasNext) toast.success('日记保存成功')
      return { success: true } as const
    } catch (error) {
      const reason = error instanceof Error ? error.message : '请重试'
      const message = creating && draft.id ? `正文已保存，照片未提交。请在当前页面重试：${reason}` : `保存失败：${reason}`
      toast.error(message)
      return { success: false, message } as const
    } finally {
      if (draft.id) void loadCalendarEntries()
    }
  }

  async function deleteEntry(id: number) {
    try {
      reportCleanup((await deleteDiaryEntry(id)).residualPaths)
      void loadCalendarEntries()
      setRevision(value => value + 1)
      setEntries((current) => current.filter((entry) => entry.id !== id))
      if (selectedEntry?.id === id) { setView('list'); setSelectedEntry(null) }
      toast.success('日记删除成功')
    } catch (error) { console.error('Failed to delete entry:', error); toast.error('删除日记失败') }
  }

  async function navigateToEntry(entry: Entry) {
    try {
      const full = await fetchDiaryEntryByDate(entry.date)
      if (!full) throw new Error('Diary not found')
      setSelectedEntry(convertToEntry(full))
    } catch (error) { console.error('获取日记内容失败:', error); setSelectedEntry(entry); toast.error('获取日记内容失败') }
  }

  async function openEntryById(id: number) {
    setLoading(true)
    try {
      setSelectedEntry(convertToEntry(await fetchDiaryEntryById(id)))
      setView('detail')
    } catch (error) {
      console.error('获取知识库来源日记失败:', error)
      toast.error('无法打开来源日记')
    } finally {
      setLoading(false)
    }
  }

  async function selectCalendarDate(date: Date) {
    setSelectedDate(null)
    const exists = allEntries.some((entry) => entry.date.toDateString() === date.toDateString())
    if (!exists) {
      if (isGuest) return void toast.error('暂无权限查看')
      if (!auth.isAdmin) return void toast.info('当天没有日记内容')
      setView('list'); toast.info(`没有找到${date.toLocaleDateString()}的日记，是否创建新日记？`, { action: { label: '创建日记', onClick: () => { setSelectedDate(date); setView('new') } } }); return
    }
    setLoading(true)
    try {
      const diary = await fetchDiaryEntryByDate(date)
      if (!diary) throw new Error('Diary not found')
      if (isGuest) {
        const firstPage = await fetchDiaryEntriesWithPagination(1, 5, '')
        if (!firstPage.entries.some((entry) => entry.id === diary.id)) return void toast.error('暂无权限查看')
      }
      setSelectedEntry(convertToEntry(diary)); setView('detail')
    } catch (error) { console.error('Error fetching diary entry by date:', error); toast.error('加载日记失败，请重试'); setView('list') }
    finally { setLoading(false) }
  }

  function mergeEntry(id: number, updates: Partial<Entry>) {
    if (updates.subtitle !== undefined) void loadCalendarEntries()
    setEntries((current) => current.map((entry) => entry.id === id ? { ...entry, ...updates } : entry))
    setSelectedEntry((current) => current?.id === id ? { ...current, ...updates } : current)
  }

  const navigation = useMemo(() => selectedEntry
    ? diaryNeighbors(entriesVisibleForNavigation(isGuest, entries, allEntries), selectedEntry.id)
    : { previous: null, next: null }, [isGuest, entries, allEntries, selectedEntry])

  return {
    auth, isGuest, entries, allEntries, entriesPerPage, totalEntriesCount, totalPages: Math.ceil(totalEntriesCount / entriesPerPage),
    view, setView, searchQuery, setSearchQuery, selectedDate, setSelectedDate, selectedEntry, setSelectedEntry,
    loading: loading || (view === 'list' && listLoading),
    currentPage, setCurrentPage, currentCalendarDate, setCurrentCalendarDate, saveEntry, deleteEntry,
    navigateToEntry, openEntryById, selectCalendarDate, mergeEntry, navigation,
  }
}

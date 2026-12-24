"use client"

import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import {
  saveYearlyAnalysis,
  addImportantEvent,
  addInvestmentImage,
  deleteAIAnalysisSection,
  deleteImportantEvent,
  deleteInvestmentImage,
  fetchYearlySummary,
  importYearlyDiaryPhoto,
  updateImportantEvent,
  type AIAnalysisSection,
  type DiaryPhoto,
  type ImportantEvent,
  type InvestmentImage,
  type YearlySummary,
} from '@/lib/yearlySummaryApi'

export type OpinionForm = { id: string | number; content: string; analysis: string }
export type AnalysisForm = { title: string; content: string; opinions: OpinionForm[] }
export type EventForm = { dates: string[]; photoPaths: string[]; description: string }

function emptySummary(year: string): YearlySummary {
  return { year, importantEvents: [], aiAnalyses: [], investmentImages: [] }
}

export function useYearlySummaryController(year: string) {
  const [summary, setSummary] = useState<YearlySummary>(() => emptySummary(year))
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    let active = true
    setIsLoading(true)
    void fetchYearlySummary(year)
      .then((data) => { if (active) setSummary(data ?? emptySummary(year)) })
      .catch((error) => { console.error('Error loading yearly summary:', error); if (active) { setSummary(emptySummary(year)); toast.error('加载年度总结失败') } })
      .finally(() => { if (active) setIsLoading(false) })
    return () => { active = false }
  }, [year])

  async function saveEvent(editing: ImportantEvent | null, form: EventForm) {
    try {
      const value = { ...form, startDate: form.dates[0], endDate: form.dates[form.dates.length - 1] }
      const saved = editing
        ? await updateImportantEvent(Number(editing.id), value, year)
        : await addImportantEvent(year, value)
      setSummary((current) => ({ ...current, importantEvents: editing ? current.importantEvents.map((event) => event.id === editing.id ? saved : event) : [...current.importantEvents, saved] }))
      toast.success('保存重要事件成功')
      return true
    } catch (error) { console.error('Error saving important event:', error); toast.error('保存重要事件失败'); return false }
  }

  async function removeEvent(id: number) {
    try { await deleteImportantEvent(id, year); setSummary((current) => ({ ...current, importantEvents: current.importantEvents.filter((event) => Number(event.id) !== id) })); toast.success('删除重要事件成功') }
    catch (error) { console.error('Error deleting important event:', error); toast.error('删除重要事件失败') }
  }

  async function saveAnalysis(editing: AIAnalysisSection | null, form: AnalysisForm) {
    try {
      const saved = await saveYearlyAnalysis(year, editing ? Number(editing.id) : null, form)
      setSummary((current) => {
        const analyses = editing ? current.aiAnalyses.map((analysis) => analysis.id === editing.id ? saved : analysis) : [...current.aiAnalyses, saved]
        analyses.sort((left, right) => new Date(left.created_at ?? 0).getTime() - new Date(right.created_at ?? 0).getTime())
        return { ...current, aiAnalyses: analyses }
      })
      toast.success('保存AI读后感成功')
      return true
    } catch (error) { console.error('Error saving AI读后感:', error); toast.error('保存AI读后感失败'); return false }
  }

  async function removeAnalysis(id: number) {
    try { await deleteAIAnalysisSection(id, year); setSummary((current) => ({ ...current, aiAnalyses: current.aiAnalyses.filter((analysis) => Number(analysis.id) !== id) })); toast.success('删除AI读后感成功') }
    catch (error) { console.error('Error deleting AI读后感:', error); toast.error('删除AI读后感失败') }
  }

  function appendImage(image: InvestmentImage) {
    setSummary((current) => current.year === year && !current.investmentImages.some((existing) => existing.id === image.id)
      ? { ...current, investmentImages: [...current.investmentImages, image] }
      : current)
  }

  async function uploadImage(file: File, date: string, token: string) {
    appendImage(await addInvestmentImage(year, file, date, token))
  }

  async function importDiaryImage(photo: DiaryPhoto) {
    const image = await importYearlyDiaryPhoto(year, photo)
    appendImage(image)
    return image
  }

  async function removeImage(id: number | string) {
    const result = await deleteInvestmentImage(year, id)
    if (!result.databaseDeleted) throw new Error('年度照片删除失败')
    setSummary((current) => current.year === year
      ? { ...current, investmentImages: current.investmentImages.filter((image) => image.id !== id) }
      : current)
    return result.residualPaths
  }

  return { summary, isLoading, isImagesLoading: isLoading, saveEvent, removeEvent, saveAnalysis, removeAnalysis, uploadImage, importDiaryImage, removeImage }
}

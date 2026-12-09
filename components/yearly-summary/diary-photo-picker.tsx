import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { fetchYearlyDiaryPhotos, type DiaryPhoto, type DiaryPhotoPage } from '@/lib/yearlySummaryApi'

type Props = {
  year: string
  onImport: (photo: DiaryPhoto) => Promise<void>
  onClose: () => void
}

export function DiaryPhotoPicker({ year, onImport, onClose }: Props) {
  const [offset, setOffset] = useState(0)
  const [retry, setRetry] = useState(0)
  const [page, setPage] = useState<DiaryPhotoPage | null>(null)
  const [failedToLoad, setFailedToLoad] = useState(false)
  const [selected, setSelected] = useState(new Map<string, DiaryPhoto>())
  const [imported, setImported] = useState(new Set<string>())
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void fetchYearlyDiaryPhotos(year, offset, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setPage(result) })
      .catch(() => { if (!controller.signal.aborted) setFailedToLoad(true) })
    return () => controller.abort()
  }, [year, offset, retry])

  function changePage(next: number) {
    setPage(null)
    setOffset(next)
  }

  function toggle(photo: DiaryPhoto) {
    setSelected((previous) => {
      const next = new Map(previous)
      if (next.has(photo.path)) next.delete(photo.path)
      else next.set(photo.path, photo)
      return next
    })
  }

  async function importSelected() {
    const remaining = new Map<string, DiaryPhoto>()
    const saved = new Set(imported)
    const total = selected.size
    let done = 0
    setProgress({ done, total })
    for (const photo of selected.values()) {
      try {
        await onImport(photo)
        saved.add(photo.path)
      } catch {
        remaining.set(photo.path, photo)
      }
      setProgress({ done: ++done, total })
    }
    setImported(saved)
    setSelected(remaining)
    setProgress(null)
    const count = total - remaining.size
    if (count) toast.success(`已添加 ${count} 张年度照片`)
    if (remaining.size) toast.error(`${remaining.size} 张添加失败，可重试已选照片`)
    else onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !progress) onClose() }}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>筛选 {year} 年日记图片</DialogTitle>
          <DialogDescription>可跨页多选。添加到年度相册后，访客也可以查看这些照片。</DialogDescription>
        </DialogHeader>

        <div className="min-h-24 overflow-y-auto p-1" aria-busy={!page && !failedToLoad}>
          {failedToLoad && <div className="flex items-center gap-3 py-4">
            <p role="alert" className="text-sm text-muted-foreground">加载日记图片失败</p>
            <Button variant="outline" size="sm" onClick={() => { setFailedToLoad(false); setRetry((current) => current + 1) }}>重试</Button>
          </div>}
          {!failedToLoad && !page && <p role="status" className="py-4 text-sm text-muted-foreground">加载日记图片中…</p>}
          {page && page.images.length === 0 && <p className="py-4 text-sm text-muted-foreground">这一页暂无图片</p>}
          {page && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {page.images.map((photo) => (
              <label key={photo.path} className="relative overflow-hidden rounded-md border bg-muted has-[:checked]:ring-2 has-[:checked]:ring-primary">
                <input type="checkbox" checked={selected.has(photo.path)} disabled={!!progress || imported.has(photo.path)}
                  aria-label={`选择 ${photo.path.split('/')[1]}`} onChange={() => toggle(photo)}
                  className="absolute left-2 top-2 size-5 accent-primary" />
                <img src={photo.url} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
                <span className="block px-2 py-1 text-xs text-muted-foreground">
                  {photo.date}{imported.has(photo.path) && ' · 已添加'}
                </span>
              </label>
            ))}
          </div>}
        </div>

        <div className="flex flex-wrap justify-between gap-2">
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={!page || page.previousOffset === null || !!progress}
              onClick={() => { if (page?.previousOffset != null) changePage(page.previousOffset) }}>上一页</Button>
            <Button variant="outline" size="sm" disabled={!page || page.nextOffset === null || !!progress}
              onClick={() => { if (page?.nextOffset != null) changePage(page.nextOffset) }}>下一页</Button>
          </div>
          <span aria-live="polite" className="self-center text-sm text-muted-foreground">
            {progress ? `已处理 ${progress.done} / ${progress.total} 张` : `已选 ${selected.size} 张`}
          </span>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={!!progress} onClick={onClose}>关闭</Button>
          <Button disabled={selected.size === 0 || !!progress} onClick={() => void importSelected()}>添加到年度相册</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

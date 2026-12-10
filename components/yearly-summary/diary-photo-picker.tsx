import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { PhotoLightbox } from '@/components/masonry-photo-gallery'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { fetchYearlyDiaryPhotos, type DiaryPhoto, type InvestmentImage, type ManagedYearlyImage } from '@/lib/yearlySummaryApi'

const PAGE_SIZE = 24

type Props = {
  year: string
  images: ManagedYearlyImage[]
  onImport: (photo: DiaryPhoto) => Promise<InvestmentImage>
  onRemove: (id: number | string) => Promise<string[]>
  onClose: () => void
}

export function DiaryPhotoPicker({ year, images, onImport, onRemove, onClose }: Props) {
  const [saved, setSaved] = useState(() => new Map(images.flatMap((image) =>
    image.sourcePath ? [[image.sourcePath, image] as const] : [],
  )))
  const [selected, setSelected] = useState(() => new Map<string, DiaryPhoto>(
    [...saved].map(([path, image]) => [path, { path, date: image.date ?? '', url: image.url }]),
  ))
  const [catalog, setCatalog] = useState<DiaryPhoto[] | null>(null)
  const [retry, setRetry] = useState(0)
  const [failedToLoad, setFailedToLoad] = useState(false)
  const [selectedOnly, setSelectedOnly] = useState(false)
  const [page, setPage] = useState(1)
  const [jump, setJump] = useState('')
  const [preview, setPreview] = useState<number | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const previewTrigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    void fetchYearlyDiaryPhotos(year, controller.signal)
      .then((photos) => { if (!controller.signal.aborted) setCatalog(photos) })
      .catch(() => { if (!controller.signal.aborted) setFailedToLoad(true) })
    return () => controller.abort()
  }, [year, retry])

  const photos = selectedOnly
    ? [...selected.values()].sort((first, second) => first.path.localeCompare(second.path))
    : catalog ?? []
  const pageCount = Math.max(1, Math.ceil(photos.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const visible = photos.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const additions = [...selected.values()].filter((photo) => !saved.has(photo.path))
  const removals = [...saved].filter(([path]) => !selected.has(path))
  const changes = additions.length + removals.length

  function changePage(next: number) {
    setPage(Math.min(pageCount, Math.max(1, next)))
    setJump('')
  }

  function toggle(photo: DiaryPhoto) {
    setSelected((previous) => {
      const next = new Map(previous)
      if (next.has(photo.path)) next.delete(photo.path)
      else next.set(photo.path, photo)
      return next
    })
  }

  async function saveChanges() {
    const resulting = new Map(saved)
    const residual: string[] = []
    let failed = 0
    let done = 0
    setProgress({ done, total: changes })
    for (const photo of additions) {
      try {
        const image = await onImport(photo)
        resulting.set(photo.path, { ...image, sourcePath: photo.path, date: photo.date })
      } catch {
        failed++
      }
      setProgress({ done: ++done, total: changes })
    }
    for (const [path, image] of removals) {
      try {
        residual.push(...await onRemove(image.id))
        resulting.delete(path)
      } catch {
        failed++
      }
      setProgress({ done: ++done, total: changes })
    }
    setSaved(resulting)
    setProgress(null)
    if (done > failed) toast.success(`已保存 ${done - failed} 项照片更改`)
    if (residual.length) toast.error(`相册记录已删除。待清理文件：${residual.join('、')}`)
    if (failed) toast.error(`${failed} 项更改失败，可再次保存`)
  }

  const loading = !selectedOnly && !catalog && !failedToLoad

  return <>
    <Dialog open onOpenChange={(open) => { if (!open && !progress) onClose() }}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>筛选 {year} 年日记图片</DialogTitle>
          <DialogDescription>添加后访客可在年度相册查看。取消勾选已入册照片并保存，会删除年度相册里的副本。</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-2">
          <Button variant={selectedOnly ? 'outline' : 'default'} size="sm" disabled={!!progress}
            onClick={() => { setSelectedOnly(false); changePage(1) }}>全部日记图片</Button>
          <Button variant={selectedOnly ? 'default' : 'outline'} size="sm" disabled={!!progress}
            onClick={() => { setSelectedOnly(true); changePage(1) }}>已选择（{selected.size}）</Button>
        </div>

        <div className="min-h-24 overflow-y-auto p-1" aria-busy={loading}>
          {failedToLoad && !selectedOnly && <div className="flex items-center gap-3 py-4">
            <p role="alert" className="text-sm text-muted-foreground">加载日记图片失败</p>
            <Button variant="outline" size="sm" onClick={() => { setFailedToLoad(false); setRetry((current) => current + 1) }}>重试</Button>
          </div>}
          {loading && <p role="status" className="py-4 text-sm text-muted-foreground">加载日记图片中…</p>}
          {(catalog || selectedOnly) && visible.length === 0 && <p className="py-4 text-sm text-muted-foreground">
            {selectedOnly ? '还没有选中的图片' : '这个年份暂无日记图片'}
          </p>}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {visible.map((photo, index) => (
              <div key={photo.path} className="relative overflow-hidden rounded-md border bg-muted has-[:checked]:ring-2 has-[:checked]:ring-primary">
                <button type="button" aria-label={`查看大图 ${photo.path.split('/')[1]}`} className="block w-full"
                  onClick={(event) => { previewTrigger.current = event.currentTarget; setPreview(index) }}>
                  <img src={photo.url} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
                </button>
                <label className="flex min-h-9 items-center gap-2 px-2 py-1 text-xs">
                  <input type="checkbox" checked={selected.has(photo.path)} disabled={!!progress}
                    aria-label={`选择 ${photo.path.split('/')[1]}`} onChange={() => toggle(photo)}
                    className="size-4 shrink-0 accent-primary" />
                  <span>{photo.date || photo.path.split('/')[1]}{saved.has(photo.path) && (selected.has(photo.path) ? ' · 已入册' : ' · 待删除')}</span>
                </label>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" disabled={currentPage === 1 || !!progress}
            onClick={() => changePage(currentPage - 1)}>上一页</Button>
          <span className="text-sm tabular-nums">第 {currentPage} / {pageCount} 页</span>
          <Button variant="outline" size="sm" disabled={currentPage === pageCount || !!progress}
            onClick={() => changePage(currentPage + 1)}>下一页</Button>
          <form className="flex gap-2" onSubmit={(event) => {
            event.preventDefault()
            if (jump && Number.isInteger(Number(jump))) changePage(Number(jump))
          }}>
            <Input className="h-8 w-20" type="number" min={1} max={pageCount} value={jump}
              disabled={pageCount === 1 || !!progress} aria-label="页码" onChange={(event) => setJump(event.target.value)} />
            <Button type="submit" variant="outline" size="sm" disabled={!jump || !!progress}>跳转</Button>
          </form>
        </div>

        <DialogFooter>
          <span aria-live="polite" className="self-center text-sm text-muted-foreground">
            {progress ? `已处理 ${progress.done} / ${progress.total} 张` : `待添加 ${additions.length} 张，待删除 ${removals.length} 张`}
          </span>
          <Button variant="outline" disabled={!!progress} onClick={onClose}>关闭</Button>
          <Button disabled={changes === 0 || !!progress} onClick={() => void saveChanges()}>保存更改</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <PhotoLightbox images={visible.map((photo) => ({ url: photo.url, alt: photo.date || photo.path }))}
      index={preview} title="日记图片预览" onIndexChange={setPreview}
      onClose={() => setPreview(null)} trigger={previewTrigger} />
  </>
}

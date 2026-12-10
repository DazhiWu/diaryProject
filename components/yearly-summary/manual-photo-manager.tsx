import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { ManagedYearlyImage } from '@/lib/yearlySummaryApi'

type Props = {
  images: ManagedYearlyImage[]
  onRemove: (id: number | string) => Promise<string[]>
  onClose: () => void
}

type ImageId = ManagedYearlyImage['id']

export function ManualPhotoManager({ images, onRemove, onClose }: Props) {
  const [photos, setPhotos] = useState(() => images.filter((image) => !image.sourcePath))
  const [selected, setSelected] = useState(new Set<ImageId>())
  const [confirmIds, setConfirmIds] = useState<ImageId[]>([])
  const [busy, setBusy] = useState(false)

  async function removePhotos() {
    setBusy(true)
    const deleted = new Set<ImageId>()
    const residual: string[] = []
    for (const id of confirmIds) {
      try {
        residual.push(...await onRemove(id))
        deleted.add(id)
      } catch {
        // Keep failed items in the list so they can be retried.
      }
    }
    setPhotos((previous) => previous.filter((photo) => !deleted.has(photo.id)))
    setSelected((previous) => new Set([...previous].filter((id) => !deleted.has(id))))
    setConfirmIds([])
    setBusy(false)
    if (deleted.size) toast.success(`已删除 ${deleted.size} 张年度照片`)
    if (deleted.size < confirmIds.length) toast.error(`${confirmIds.length - deleted.size} 张删除失败，可重试`)
    if (residual.length) toast.error(`相册记录已删除。待清理文件：${residual.join('、')}`)
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>管理上传照片</DialogTitle>
          <DialogDescription>这里列出手动上传和未关联日记来源的年度照片。</DialogDescription>
        </DialogHeader>
        {photos.length ? <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-primary" checked={selected.size === photos.length}
            disabled={busy || confirmIds.length > 0}
            onChange={(event) => setSelected(event.target.checked ? new Set(photos.map((photo) => photo.id)) : new Set())} />
          全选（{photos.length} 张）
        </label> : <p className="py-4 text-sm text-muted-foreground">暂无可管理的上传照片</p>}
        <ul className="min-h-0 space-y-2 overflow-y-auto p-1">
          {photos.map((photo) => (
            <li key={photo.id} className="flex items-center gap-2 rounded-md border p-2">
              <label className="flex min-w-0 flex-1 items-center gap-3 text-sm">
                <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={selected.has(photo.id)}
                  disabled={busy || confirmIds.length > 0} aria-label={`选择 ${photo.path}`}
                  onChange={(event) => {
                    const checked = event.target.checked
                    setSelected((previous) => {
                      const next = new Set(previous)
                      if (checked) next.add(photo.id)
                      else next.delete(photo.id)
                      return next
                    })
                  }} />
                <img src={photo.url} alt="" loading="lazy" className="size-12 shrink-0 rounded-md object-cover" />
                <span className="min-w-0">
                  <span className="block truncate">{photo.path.split('/')[1]}</span>
                  {photo.date && <span className="text-xs text-muted-foreground">{photo.date}</span>}
                </span>
              </label>
              <Button type="button" variant="outline" size="sm" aria-label={`删除 ${photo.path}`}
                disabled={busy || confirmIds.length > 0} onClick={() => setConfirmIds([photo.id])}>删除</Button>
            </li>
          ))}
        </ul>
        <DialogFooter>
          {confirmIds.length > 0 ? <>
            <span role="status" className="self-center text-sm">将从年度相册删除 {confirmIds.length} 张照片</span>
            <Button variant="outline" disabled={busy} onClick={() => setConfirmIds([])}>取消</Button>
            <Button variant="destructive" disabled={busy} onClick={() => void removePhotos()}>{busy ? '删除中…' : '确认删除'}</Button>
          </> : <>
            <Button variant="outline" onClick={onClose}>关闭</Button>
            <Button variant="destructive" disabled={!selected.size} onClick={() => setConfirmIds([...selected])}>删除所选（{selected.size}）</Button>
          </>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

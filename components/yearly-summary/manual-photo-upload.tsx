import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

type Props = {
  files: File[]
  onUpload: (file: File, date: string, token: string) => Promise<void>
  onClose: () => void
}

function FileThumbnail({ file }: { file: File }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const preview = URL.createObjectURL(file)
    setUrl(preview)
    return () => URL.revokeObjectURL(preview)
  }, [file])
  return url && <img src={url} alt="" className="size-12 shrink-0 rounded-md object-cover" />
}

export function ManualPhotoUpload({ files, onUpload, onClose }: Props) {
  const [queue, setQueue] = useState(() => files.map((file) => ({ file, token: crypto.randomUUID() })))
  const [date, setDate] = useState('')
  const [dateLocked, setDateLocked] = useState(false)
  const [busy, setBusy] = useState(false)

  function move(index: number, direction: number) {
    setQueue((previous) => {
      const next = [...previous]
      const [item] = next.splice(index, 1)
      next.splice(index + direction, 0, item)
      return next
    })
  }

  async function upload() {
    if (!date || busy) return
    setBusy(true)
    setDateLocked(true)
    let completed = 0
    try {
      for (const item of queue) {
        await onUpload(item.file, date, item.token)
        completed++
        setQueue((previous) => previous.slice(1))
      }
      toast.success(`已上传 ${completed} 张年度照片`)
      onClose()
    } catch {
      if (completed) toast.success(`已上传 ${completed} 张年度照片`)
      toast.error('上传已暂停，请重试剩余图片')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>上传年度照片</DialogTitle>
          <DialogDescription>确认图片顺序。以下图片都会在左下角显示同一个日期。</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-col gap-4" onSubmit={(event) => { event.preventDefault(); void upload() }}>
          <label className="grid gap-2 text-sm">
            本批照片日期
            <Input type="date" required value={date} disabled={dateLocked} onChange={(event) => setDate(event.target.value)} />
          </label>
          <ol className="min-h-0 space-y-2 overflow-y-auto p-1">
            {queue.map(({ file, token }, index) => (
              <li key={token} className="flex items-center gap-2 rounded-md border p-2">
                <span className="w-5 shrink-0 text-center text-xs tabular-nums">{index + 1}</span>
                <FileThumbnail file={file} />
                <span className="min-w-0 flex-1 truncate text-sm" title={file.name}>{file.name}</span>
                <Button type="button" variant="ghost" size="icon" disabled={busy || dateLocked || index === 0}
                  onClick={() => move(index, -1)} aria-label={`前移 ${file.name}`}><ChevronUp className="size-4" /></Button>
                <Button type="button" variant="ghost" size="icon" disabled={busy || dateLocked || index === queue.length - 1}
                  onClick={() => move(index, 1)} aria-label={`后移 ${file.name}`}><ChevronDown className="size-4" /></Button>
              </li>
            ))}
          </ol>
          <DialogFooter>
            <span aria-live="polite" className="self-center text-sm text-muted-foreground">剩余 {queue.length} 张</span>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>关闭</Button>
            <Button type="submit" disabled={busy || !date || queue.length === 0}>
              {busy ? '上传中…' : dateLocked ? '重试剩余图片' : '按顺序上传'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

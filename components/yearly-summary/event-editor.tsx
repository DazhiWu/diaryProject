import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import Image from 'next/image'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { EventForm } from '@/hooks/useYearlySummaryController'
import { formatEventDates, parseEventDates } from '@/lib/eventDates'
import { fetchEventPhotos } from '@/lib/yearlySummaryApi'

export function EventImages({ urls }: { urls?: string[] }) {
  if (!urls?.length) return null
  return <div className="mt-3 grid grid-cols-3 gap-2">
    {urls.map(url => <a key={url} href={url} target="_blank" rel="noreferrer">
      <Image src={url} unoptimized width={160} height={160} alt="事件配图" className="aspect-square w-full rounded-lg object-cover" onError={e => { e.currentTarget.parentElement?.setAttribute('hidden', '') }} />
    </a>)}
  </div>
}

function photoUrl(path: string) { return '/api/media/diary?path=' + encodeURIComponent(path) }

type Props = {
  year: string
  form: EventForm
  setForm: Dispatch<SetStateAction<EventForm>>
  close: () => void
  save: () => void
}

export function EventEditor({ year, form, setForm, close, save }: Props) {
  const [dateText, setDateText] = useState(() => formatEventDates(form.dates))
  const { dates, error: dateError } = parseEventDates(year, dateText)
  const confirmed = dates.length > 0 && dates.length === form.dates.length && dates.every((date, i) => date === form.dates[i])
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [photos, setPhotos] = useState<string[]>([])
  const [picked, setPicked] = useState<string[]>([])

  async function confirm() {
    setLoading(true)
    setError(false)
    try {
      pending.current = new AbortController()
      const available = await fetchEventPhotos(year, dates, pending.current.signal)
      if (pending.current.signal.aborted) return
      const selected = new Set(form.photoPaths)
      const photoPaths = available.filter(path => selected.has(path))
      setForm(current => ({ ...current, dates, photoPaths }))
      setPicked(photoPaths)
      setPhotos(available)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  return <>
    <fieldset className="min-w-0 space-y-3" disabled={loading}>
      <Label htmlFor="event-dates">事件日期（{year} 年）</Label>
      <Textarea id="event-dates" rows={2} maxLength={4096} value={dateText} placeholder="1.1 1.2 1.5-1.7"
        aria-invalid={!!dateError} aria-describedby="event-date-help event-date-result"
        onChange={e => { setDateText(e.target.value); setError(false) }} />
      <p id="event-date-help" className="text-xs text-muted-foreground">只填月.日，用空格或逗号分隔。连续日期用短横线连接，如 4.5-6.1。</p>
      <p id="event-date-result" aria-live="polite" className={dateError ? 'break-all text-sm text-destructive' : 'text-sm text-muted-foreground'}>
        {dateError || (dates.length > 0 && `${confirmed ? '已确认' : '已识别'} ${dates.length} 天 · ${formatEventDates(dates)}`)}
      </p>
      <Button size="sm" disabled={!dates.length || loading} onClick={confirm}>{loading ? '查找图片中…' : confirmed ? '重新选图' : '确认日期'}</Button>
      {error && <p role="alert">图片加载失败，请重新确认日期。</p>}
      {confirmed && <EventImages urls={form.photoPaths.map(photoUrl)} />}
    </fieldset>
    <Label htmlFor="description">事件简介</Label>
    <Textarea id="description" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} rows={2} maxLength={20000} />
    <DialogFooter><Button variant="outline" onClick={close}>取消</Button><Button disabled={!confirmed || loading} onClick={save}>保存</Button></DialogFooter>
    <Dialog open={photos.length > 0} onOpenChange={open => { if (!open) setPhotos([]) }}>
      <DialogContent>
        <DialogHeader><DialogTitle>选择日记图片</DialogTitle><DialogDescription>已选 {picked.length} / {photos.length} 张，可多选或不选。保存后，访客也能看到选中的图片。</DialogDescription></DialogHeader>
        <div className="grid max-h-[55dvh] grid-cols-3 gap-2 overflow-y-auto">
          {photos.map(path => <label key={path} className="relative cursor-pointer text-center text-xs">
            <Image unoptimized src={photoUrl(path)} width={160} height={160} alt="" className="aspect-square w-full rounded-lg object-cover" />
            <input className="absolute left-2 top-2 size-5" type="checkbox" checked={picked.includes(path)}
              onChange={e => setPicked(e.target.checked ? [...picked, path] : picked.filter(p => p !== path))} />
            {path.slice(9, 11)}/{path.slice(11, 13)}
          </label>)}
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setPicked([])}>清空选择</Button>
          <Button onClick={() => { setForm({ ...form, photoPaths: picked }); setPhotos([]) }}>确定</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>
}

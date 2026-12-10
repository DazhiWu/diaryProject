import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import MasonryPhotoGallery from '@/components/masonry-photo-gallery'
import { fetchManagedYearlyPhotos, type DiaryPhoto, type InvestmentImage, type ManagedYearlyImage } from '@/lib/yearlySummaryApi'
import { DiaryPhotoPicker } from './diary-photo-picker'
import { ManualPhotoUpload } from './manual-photo-upload'
import { ManualPhotoManager } from './manual-photo-manager'

const PHOTO_FORMATS = '.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif'

type Props = {
  year: string
  images: InvestmentImage[]
  isAdmin: boolean
  isLoading: boolean
  onUpload: (file: File, date: string, token: string) => Promise<void>
  onImport: (photo: DiaryPhoto) => Promise<InvestmentImage>
  onRemove: (id: number | string) => Promise<string[]>
}

type ManagementMode = 'picker' | 'manual'

export function GallerySection({ year, images, isAdmin, isLoading, onUpload, onImport, onRemove }: Props) {
  const uploadInput = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [opening, setOpening] = useState(false)
  const [management, setManagement] = useState<{ mode: ManagementMode; photos: ManagedYearlyImage[] } | null>(null)

  async function openManagement(mode: ManagementMode) {
    setOpening(true)
    try { setManagement({ mode, photos: await fetchManagedYearlyPhotos(year) }) }
    catch { toast.error('加载年度照片列表失败') }
    finally { setOpening(false) }
  }

  return <Card className="p-6">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-2xl font-bold">年度照片</h2>
      {isAdmin && <div className="flex flex-wrap gap-2">
        <input ref={uploadInput} type="file" multiple accept={PHOTO_FORMATS} aria-label="选择年度照片" className="hidden" onChange={(event) => {
          const chosen = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          if (chosen.length) setFiles(chosen)
        }} />
        <Button variant="outline" disabled={opening || isLoading} onClick={() => uploadInput.current?.click()}>上传图片</Button>
        <Button variant="outline" disabled={opening || isLoading} onClick={() => void openManagement('picker')}>筛选日记图片</Button>
        <Button variant="outline" disabled={opening || isLoading} onClick={() => void openManagement('manual')}>管理上传照片</Button>
      </div>}
    </div>
    <div className="space-y-4">
      {isLoading ? <div className="flex justify-center items-center py-16"><div className="flex flex-col items-center gap-2"><div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" /><p className="text-muted-foreground">加载图片中...</p></div></div> : <MasonryPhotoGallery images={images} />}
    </div>
    {isAdmin && files.length > 0 && <ManualPhotoUpload files={files} onUpload={onUpload} onClose={() => setFiles([])} />}
    {isAdmin && management?.mode === 'picker' && <DiaryPhotoPicker year={year} images={management.photos} onImport={onImport}
      onRemove={onRemove} onClose={() => setManagement(null)} />}
    {isAdmin && management?.mode === 'manual' && <ManualPhotoManager images={management.photos}
      onRemove={onRemove} onClose={() => setManagement(null)} />}
  </Card>
}

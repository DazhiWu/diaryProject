import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import MasonryPhotoGallery from '@/components/masonry-photo-gallery'
import type { DiaryPhoto, InvestmentImage } from '@/lib/yearlySummaryApi'
import { DiaryPhotoPicker } from './diary-photo-picker'

const PHOTO_FORMATS = '.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif'

type Props = {
  year: string
  images: InvestmentImage[]
  isAdmin: boolean
  isLoading: boolean
  onUpload: (file: File) => Promise<void>
  onImport: (photo: DiaryPhoto) => Promise<void>
}

export function GallerySection({ year, images, isAdmin, isLoading, onUpload, onImport }: Props) {
  const uploadInput = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)

  async function upload(file: File) {
    setUploading(true)
    try { await onUpload(file) }
    finally { setUploading(false) }
  }

  return <Card className="p-6">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-2xl font-bold">年度照片</h2>
      {isAdmin && <div className="flex flex-wrap gap-2">
        <input ref={uploadInput} type="file" accept={PHOTO_FORMATS} aria-label="选择年度照片" className="hidden" onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void upload(file)
        }} />
        <Button variant="outline" disabled={uploading || isLoading} onClick={() => uploadInput.current?.click()}>
          {uploading ? '压缩并上传中…' : '上传图片'}
        </Button>
        <Button variant="outline" disabled={uploading || isLoading} onClick={() => setPickerOpen(true)}>筛选日记图片</Button>
      </div>}
    </div>
    <div className="space-y-4">
      {isLoading ? <div className="flex justify-center items-center py-16"><div className="flex flex-col items-center gap-2"><div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" /><p className="text-muted-foreground">加载图片中...</p></div></div> : <MasonryPhotoGallery images={images} />}
    </div>
    {isAdmin && pickerOpen && <DiaryPhotoPicker year={year} onImport={onImport} onClose={() => setPickerOpen(false)} />}
  </Card>
}

"use client"

import { useRef, useState, type RefObject } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { ChevronLeft, ChevronRight, Maximize2, X } from 'lucide-react'

import { cn } from '@/lib/utils'
import type { InvestmentImage } from '@/lib/yearlySummaryApi'

interface MasonryPhotoGalleryProps {
  images: InvestmentImage[]
  className?: string
}

interface PhotoCardProps {
  image: InvestmentImage
  index: number
  onOpen: (button: HTMLButtonElement) => void
}

function PhotoCard({ image, index, onOpen }: PhotoCardProps) {
  const [loaded, setLoaded] = useState(false)

  return (
    <button type="button" aria-label={`查看第 ${index + 1} 张年度照片`} aria-haspopup="dialog"
      onClick={(event) => onOpen(event.currentTarget)}
      className="group relative mb-4 block w-full break-inside-avoid overflow-hidden rounded-xl bg-muted text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
      <img src={image.url} alt={image.alt} loading="lazy" onLoad={() => setLoaded(true)}
        className={cn('block w-full motion-safe:transition-[opacity,scale] motion-safe:duration-300 group-hover:scale-[1.03]', loaded ? 'opacity-100' : 'opacity-0')} />
      {!loaded && <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-muted" />}
      <span aria-hidden="true"
        className="absolute right-3 bottom-3 rounded-full bg-black/60 p-2 text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
        <Maximize2 className="size-4" />
      </span>
    </button>
  )
}

const controls = 'grid size-11 shrink-0 place-items-center rounded-full border border-white/15 bg-black/55 text-white backdrop-blur-md transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'
const THUMBNAIL_COUNT = 5

type LightboxProps = {
  images: readonly Pick<InvestmentImage, 'url' | 'alt'>[]
  index: number | null
  title?: string
  onIndexChange: (index: number) => void
  onClose: () => void
  trigger: RefObject<HTMLButtonElement | null>
}

export function PhotoLightbox({ images, index, title = '年度照片', onIndexChange, onClose, trigger }: LightboxProps) {
  const activeIndex = Math.min(index ?? 0, images.length - 1)
  const current = images[activeIndex]
  if (!current) return null

  function move(direction: number) {
    onIndexChange((activeIndex + direction + images.length) % images.length)
  }

  const firstThumbnail = Math.max(0, Math.min(activeIndex - 2, images.length - THUMBNAIL_COUNT))
  const thumbnails = images.slice(firstThumbnail, firstThumbnail + THUMBNAIL_COUNT)
  const hasMultiplePhotos = images.length > 1

  return (
    <Dialog.Root open={index !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#080a0f]/85 backdrop-blur-md motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0" />
        <Dialog.Content aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            if (trigger.current?.isConnected) {
              event.preventDefault()
              trigger.current.focus()
            }
          }}
          onKeyDown={(event) => {
            if (hasMultiplePhotos && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
              event.preventDefault()
              move(event.key === 'ArrowLeft' ? -1 : 1)
            }
          }}
          className="fixed top-1/2 left-1/2 z-50 flex h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-6xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#16191f]! bg-none! text-white shadow-2xl! sm:h-[min(90dvh,56rem)] sm:w-[calc(100%-3rem)] sm:rounded-3xl">
          <header className="flex items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <Dialog.Title className="text-sm font-semibold tracking-wide sm:text-base">{title}</Dialog.Title>
              <span aria-live="polite" className="text-xs tabular-nums text-white/65">{activeIndex + 1} / {images.length}</span>
            </div>
            <Dialog.Close className={controls} aria-label="关闭大图">
              <X className="size-5" aria-hidden="true" />
            </Dialog.Close>
          </header>

          <div className="relative min-h-0 flex-1 overflow-hidden border-y border-white/8 bg-[#0b0d11]">
            <img key={current.url} src={current.url} alt={current.alt}
              className="absolute inset-0 size-full object-contain p-2 sm:px-16 sm:py-3" />
            {hasMultiplePhotos && <>
              <button type="button" className={cn(controls, 'absolute top-1/2 left-2 -translate-y-1/2 sm:left-3')}
                onClick={() => move(-1)} aria-label="上一张">
                <ChevronLeft className="size-5" aria-hidden="true" />
              </button>
              <button type="button" className={cn(controls, 'absolute top-1/2 right-2 -translate-y-1/2 sm:right-3')}
                onClick={() => move(1)} aria-label="下一张">
                <ChevronRight className="size-5" aria-hidden="true" />
              </button>
            </>}
          </div>

          {hasMultiplePhotos && (
            <nav aria-label="照片缩略图" className="flex shrink-0 justify-center gap-2 px-3 py-3 sm:gap-3">
              {thumbnails.map((photo, position) => {
                const index = firstThumbnail + position
                return (
                  <button key={photo.url} type="button" aria-label={`切换到第 ${index + 1} 张`}
                    aria-current={index === activeIndex ? 'true' : undefined}
                    onClick={() => onIndexChange(index)}
                    className={cn(
                      'h-11 w-12 min-w-0 overflow-hidden rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:h-14 sm:w-20',
                      index === activeIndex ? 'border-white ring-1 ring-white' : 'border-white/15 opacity-65 hover:opacity-100',
                    )}>
                    <img src={photo.url} alt="" className="size-full object-cover" />
                  </button>
                )
              })}
            </nav>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function MasonryPhotoGallery({ images, className }: MasonryPhotoGalleryProps) {
  const [currentIndex, setCurrentIndex] = useState<number | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  if (images.length === 0) {
    return <p className="rounded-xl bg-muted py-16 text-center text-sm text-muted-foreground">暂无图片</p>
  }

  return (
    <div className={cn('space-y-4', className)}>
      <div className="columns-1 gap-4 sm:columns-2 lg:columns-3 xl:columns-4">
        {images.map((image, index) => (
          <PhotoCard key={image.id} image={image} index={index} onOpen={(button) => {
            trigger.current = button
            setCurrentIndex(index)
          }} />
        ))}
      </div>
      <p className="mt-6 text-center text-sm text-muted-foreground">共 {images.length} 张照片</p>
      <PhotoLightbox images={images} index={currentIndex} onIndexChange={setCurrentIndex}
        onClose={() => setCurrentIndex(null)} trigger={trigger} />
    </div>
  )
}

export default MasonryPhotoGallery

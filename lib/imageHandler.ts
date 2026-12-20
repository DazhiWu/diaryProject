export function compressImage(file: File, maxWidth = 1920, quality = 0.8): Promise<File> {
  return encodeWebP(file, maxWidth, quality)
}

export function stampPhotoDate(file: File, date: string): Promise<File> {
  return encodeWebP(file, 1920, 0.8, date)
}

async function encodeWebP(file: File, maxWidth: number, quality: number, date?: string): Promise<File> {
  const source = URL.createObjectURL(file)
  const canvas = document.createElement('canvas')
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('无法读取这张图片'))
      image.src = source
    })
    const context = canvas.getContext('2d')
    if (!context || !image.naturalWidth || !image.naturalHeight) throw new Error('无法压缩这张图片')

    // Bound both dimensions, including long screenshots on mobile browsers.
    const scale = Math.min(1, maxWidth / image.naturalWidth, 4096 / Math.max(image.naturalWidth, image.naturalHeight))
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    if (date) drawDate(context, date)
    const blob = await exportWebP(context, quality)
    return new File([blob], `${file.name.replace(/\.[^.]*$/u, '')}.webp`, { type: blob.type })
  } finally {
    canvas.width = canvas.height = 0
    URL.revokeObjectURL(source)
  }
}

async function exportWebP(context: CanvasRenderingContext2D, quality: number): Promise<Blob> {
  const { canvas } = context
  const native = await new Promise<Blob | null>(resolve => {
    canvas.toBlob(resolve, 'image/webp', quality)
  }).catch(() => null)
  if (native?.type === 'image/webp' && native.size > 0) return native

  // Some browsers silently export PNG when WebP encoding is unavailable.
  try {
    const { default: encode } = await import('@jsquash/webp/encode.js')
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
    const bytes = await encode(pixels, { quality: Math.round(quality * 100) })
    if (bytes.byteLength) return new Blob([bytes], { type: 'image/webp' })
  } catch {
    // Keep device-specific encoder details out of user-facing errors.
  }
  throw new Error('照片转换失败，请刷新页面重试或选择较小的图片')
}

function drawDate(context: CanvasRenderingContext2D, date: string): void {
  const { width, height } = context.canvas
  const shortEdge = Math.min(width, height)
  const inset = Math.round(shortEdge * 0.035)
  const fontSize = Math.min(56, shortEdge * 0.065, (width - inset * 2) / 8.5)
  const padding = fontSize * 0.55
  const labelHeight = fontSize * 1.7
  const top = height - inset - labelHeight

  context.font = `600 ${fontSize}px ui-monospace, monospace`
  context.textBaseline = 'middle'
  const labelWidth = context.measureText(date).width + padding * 2
  context.beginPath()
  context.roundRect(inset, top, labelWidth, labelHeight, fontSize * 0.28)
  context.fillStyle = 'rgba(15, 18, 22, 0.76)'
  context.fill()
  context.fillStyle = '#fff'
  context.fillText(date, inset + padding, top + labelHeight / 2)
}

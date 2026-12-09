export function compressImage(file: File, maxWidth = 1920, quality = 0.8): Promise<File> {
  return encodeWebP(file, maxWidth, quality)
}

export function stampPhotoDate(file: File, date: string): Promise<File> {
  return encodeWebP(file, 1920, 0.8, date)
}

async function encodeWebP(file: File, maxWidth: number, quality: number, date?: string): Promise<File> {
  const source = URL.createObjectURL(file)
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('无法读取这张图片'))
      image.src = source
    })
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context || !image.naturalWidth || !image.naturalHeight) throw new Error('无法压缩这张图片')

    canvas.width = Math.min(image.naturalWidth, maxWidth)
    canvas.height = Math.max(1, Math.round(image.naturalHeight * canvas.width / image.naturalWidth))
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    if (date) drawDate(context, date)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality))
    if (blob?.type !== 'image/webp') throw new Error('无法生成 WebP 图片')
    return new File([blob], `${file.name.replace(/\.[^.]*$/u, '')}.webp`, { type: blob.type })
  } finally {
    URL.revokeObjectURL(source)
  }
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

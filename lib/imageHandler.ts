export async function compressImage(file: File, maxWidth = 1920, quality = 0.8): Promise<File> {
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
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality))
    if (blob?.type !== 'image/webp') throw new Error('无法生成 WebP 图片')
    return new File([blob], `${file.name.replace(/\.[^.]*$/u, '')}.webp`, { type: blob.type })
  } finally {
    URL.revokeObjectURL(source)
  }
}

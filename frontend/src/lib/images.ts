/** Shrink a photo in the browser before upload (max 768px, JPEG) - faster and kinder to the free AI tier. */
export async function downscale(file: File, max = 768): Promise<{ mime: string; data: string }> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image()
      i.onload = () => res(i)
      i.onerror = () => rej(new Error("That file doesn't look like a picture."))
      i.src = url
    })
    const scale = Math.min(1, max / Math.max(img.width, img.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.width * scale)
    canvas.height = Math.round(img.height * scale)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8)
    return { mime: 'image/jpeg', data: dataUrl.split(',')[1] }
  } finally {
    URL.revokeObjectURL(url)
  }
}

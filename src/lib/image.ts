/** Riduce una foto: versione per la lettura (max 1600 px) e miniatura (240 px). */
async function toBitmap(src: Blob | HTMLCanvasElement): Promise<ImageBitmap | HTMLCanvasElement> {
  if (src instanceof HTMLCanvasElement) return src
  try { return await createImageBitmap(src, { imageOrientation: 'from-image' }) } catch { return await createImageBitmap(src) }
}

function draw(img: ImageBitmap | HTMLCanvasElement, max: number) {
  const w = img.width, h = img.height
  const k = Math.min(1, max / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.round(w * k); c.height = Math.round(h * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c
}

const blob = (c: HTMLCanvasElement, q: number) =>
  new Promise<Blob>((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Foto non leggibile'))), 'image/jpeg', q))

export async function prepare(src: Blob | HTMLCanvasElement, max = 1600): Promise<{ full: Blob; thumb: Blob }> {
  const img = await toBitmap(src)
  const full = await blob(draw(img, max), 0.82)
  const thumb = await blob(draw(img, 240), 0.7)
  if ('close' in img) img.close()
  return { full, thumb }
}

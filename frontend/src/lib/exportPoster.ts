/**
 * Turn the poster <svg> into a PNG or PDF entirely in the browser.
 *
 * SVG drawn into a canvas can't see the page's web fonts, so the fonts are
 * inlined as data URLs first. The poster has no external images, so the
 * canvas never gets "tainted" and toBlob() always works.
 */
import caveat500 from '@fontsource/caveat/files/caveat-latin-500-normal.woff2?url'
import caveat700 from '@fontsource/caveat/files/caveat-latin-700-normal.woff2?url'
import shrikhand from '@fontsource/shrikhand/files/shrikhand-latin-400-normal.woff2?url'
import jakarta from '@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2?url'

let fontCss: Promise<string> | null = null

async function dataUrl(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob()
  return new Promise((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.onerror = rej
    r.readAsDataURL(blob)
  })
}

function fonts(): Promise<string> {
  fontCss ??= (async () => {
    const [s, c5, c7, j] = await Promise.all([shrikhand, caveat500, caveat700, jakarta].map(dataUrl))
    return [
      `@font-face{font-family:Shrikhand;src:url(${s}) format('woff2');font-weight:400 900}`,
      `@font-face{font-family:Caveat;src:url(${c5}) format('woff2');font-weight:400 600}`,
      `@font-face{font-family:Caveat;src:url(${c7}) format('woff2');font-weight:700 900}`,
      `@font-face{font-family:'Plus Jakarta Sans Variable';src:url(${j}) format('woff2');font-weight:200 800}`,
    ].join('\n')
  })()
  return fontCss
}

export async function svgToCanvas(svg: SVGSVGElement, scale = 2): Promise<HTMLCanvasElement> {
  const w = svg.viewBox.baseVal.width
  const h = svg.viewBox.baseVal.height
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('width', String(w))
  clone.setAttribute('height', String(h))
  clone.removeAttribute('style')
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
  style.textContent = await fonts()
  clone.insertBefore(style, clone.firstChild)
  const xml = new XMLSerializer().serializeToString(clone)
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = new Image()
    img.decoding = 'sync'
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('Could not draw the poster')); img.src = url })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * scale)
    canvas.height = Math.round(h * scale)
    const ctx = canvas.getContext('2d')!
    ctx.scale(scale, scale)
    ctx.drawImage(img, 0, 0, w, h)
    return canvas
  } finally {
    URL.revokeObjectURL(url)
  }
}

function download(href: string, name: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export const fileName = (title: string, style: string, ext: string) =>
  `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'trip'}-${style}.${ext}`

export async function exportPng(svg: SVGSVGElement, name: string) {
  const canvas = await svgToCanvas(svg, 2)
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Export failed'))), 'image/png'))
  const url = URL.createObjectURL(blob)
  download(url, name)
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export async function exportPdf(svg: SVGSVGElement, name: string) {
  const [{ jsPDF }, canvas] = await Promise.all([import('jspdf'), svgToCanvas(svg, 2)])
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
  pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 210, 297)
  pdf.save(name)
}

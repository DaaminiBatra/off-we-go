/** "Your trip at a glance" card and the poster maker. */
import clsx from 'clsx'
import { motion } from 'framer-motion'
import { Download, FileText, Image as ImageIcon, RotateCcw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { exportPdf, exportPng, fileName } from '../../lib/exportPoster'
import type { Plan } from '../../lib/types'
import { Button } from '../ui'
import { OverviewMap, Poster, type ArtStyle } from './OverviewArt'

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(800)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

export function TripOverview({ plan, onPoster }: { plan: Plan; onPoster: () => void }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const [run, setRun] = useState(0)
  // phones: draw on a slightly larger canvas and let the SVG scale down
  const width = w < 560 ? Math.max(420, w) : w
  const height = Math.round(width < 560 ? width * 1.25 : Math.min(460, width * 0.5))
  return (
    <section aria-labelledby="overview-h" className="sticker p-3 sm:p-4 !bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <h2 id="overview-h" className="font-display text-xl sm:text-2xl">Your trip at a glance</h2>
        <div className="flex gap-2">
          <Button size="sm" variant="soft" onClick={() => setRun((r) => r + 1)} aria-label="Replay the route animation"><RotateCcw size={15} />Replay</Button>
          <Button size="sm" onClick={onPoster}><ImageIcon size={15} />Make a poster</Button>
        </div>
      </div>
      <div ref={ref} className="mt-2 rounded-xl overflow-hidden border-2 border-ink/15 bg-paper">
        <svg key={run} viewBox={`0 0 ${width} ${height}`} width="100%" role="img"
          aria-label={`Route map: ${plan.legs.map((l) => `${l.from} to ${l.to} by ${l.mode}`).join(', ') || plan.cities.map((c) => c.name).join(', ')}`}>
          <OverviewMap plan={plan} width={width} height={height} style="app" animate />
        </svg>
      </div>
    </section>
  )
}

const STYLES: { key: Exclude<ArtStyle, 'app'>; label: string; blurb: string }[] = [
  { key: 'watercolour', label: 'Watercolour', blurb: 'Soft washes, painted feel' },
  { key: 'sketch', label: 'Hand-drawn', blurb: 'Notebook doodle, sketchy arrows' },
  { key: 'postcard', label: 'Postcard', blurb: 'Stickers, stamp and airmail' },
]

export function PosterModal({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  const [style, setStyle] = useState<Exclude<ArtStyle, 'app'>>('postcard')
  const [busy, setBusy] = useState<'png' | 'pdf' | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const svg = useRef<SVGSVGElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const save = async (kind: 'png' | 'pdf') => {
    if (!svg.current) return
    setBusy(kind); setErr(null)
    try {
      const name = fileName(plan.title, style, kind)
      await (kind === 'png' ? exportPng(svg.current, name) : exportPdf(svg.current, name))
    } catch (e) {
      setErr((e as Error).message || 'Export failed. Try again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <motion.div className="fixed inset-0 z-50 bg-ink/40 grid place-items-center p-3 sm:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div role="dialog" aria-modal="true" aria-labelledby="poster-h" onClick={(e) => e.stopPropagation()}
        initial={{ y: 30, scale: 0.97 }} animate={{ y: 0, scale: 1 }} exit={{ y: 30, scale: 0.97 }}
        className="bg-paper border-2 border-ink rounded-2xl shadow-[6px_8px_0_#22306b40] w-full max-w-5xl max-h-[94vh] overflow-hidden grid md:grid-cols-[1fr_280px]">
        <div className="bg-paper-deep/60 p-3 sm:p-5 overflow-auto max-h-[52vh] md:max-h-[94vh]">
          <div className="mx-auto max-w-[520px] shadow-[4px_6px_0_#22306b30] rounded-sm overflow-hidden">
            <Poster plan={plan} style={style} svgRef={svg} />
          </div>
        </div>
        <div className="p-5 flex flex-col gap-4 overflow-y-auto">
          <div className="flex items-start justify-between">
            <h2 id="poster-h" className="font-display text-2xl">Trip poster</h2>
            <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-paper-deep cursor-pointer"><X /></button>
          </div>
          <fieldset>
            <legend className="text-sm font-semibold text-ink-soft mb-2">Pick a style</legend>
            <div className="grid gap-2">
              {STYLES.map((s) => (
                <label key={s.key} className={clsx('rounded-xl border-2 px-3 py-2 cursor-pointer transition-all',
                  style === s.key ? 'border-ink bg-card shadow-[3px_4px_0_#22306b]' : 'border-ink/20 bg-card/60 hover:border-ink/50')}>
                  <input type="radio" name="poster-style" value={s.key} checked={style === s.key} onChange={() => setStyle(s.key)} className="sr-only" />
                  <span className="font-bold block">{s.label}</span>
                  <span className="text-xs text-ink-soft">{s.blurb}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-2">
            <Button onClick={() => save('png')} disabled={!!busy}><Download size={16} />{busy === 'png' ? 'Saving…' : 'Download PNG'}</Button>
            <Button variant="soft" onClick={() => save('pdf')} disabled={!!busy}><FileText size={16} />{busy === 'pdf' ? 'Saving…' : 'Download PDF (A4)'}</Button>
          </div>
          {err && <p className="text-sm text-rose font-semibold" role="alert">{err}</p>}
          <p className="text-xs text-ink-faint">Made in your browser, nothing is uploaded. Place data © OpenStreetMap contributors.</p>
        </div>
      </motion.div>
    </motion.div>
  )
}

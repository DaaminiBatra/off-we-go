import { setWorkerUrl } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// Bundlers don't emit MapLibre's worker file on their own; point MapLibre at it explicitly.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { Pause, Play } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Map, { Layer, Marker, Source, type MapRef } from 'react-map-gl/maplibre'
import { THEME_EMOJI } from '../doodles'
import { dayColor, MODE_EMOJI } from '../../lib/format'
import { bearing, curve } from '../../lib/maps'
import type { Day } from '../../lib/types'

// Free, keyless OpenStreetMap vector style (OpenFreeMap)
setWorkerUrl(workerUrl)

const STYLE = 'https://tiles.openfreemap.org/styles/positron'
// If the tile service is unreachable, keep the route + pins on a plain paper background.
const FALLBACK_STYLE = {
  version: 8 as const, sources: {},
  layers: [{ id: 'paper', type: 'background' as const, paint: { 'background-color': '#e7f4f0' } }],
}

interface Props {
  day: Day
  activeId: string | null
  onPick: (id: string) => void
  /** Called as "Play my day" reaches each stop (highlight it, don't scroll). */
  onPlayStop?: (id: string | null) => void
}

const STEP_MS = 1700 // time per stop: ~75% travelling, ~25% lingering

/** For each stop, the index of the nearest route vertex, searching forward so the order is kept. */
export function stopIndices(line: [number, number][], stops: { lat: number; lng: number }[]): number[] {
  const out: number[] = []
  let from = 0
  for (const s of stops) {
    let best = from
    let bd = Infinity
    for (let i = from; i < line.length; i++) {
      const d = (line[i][0] - s.lng) ** 2 + (line[i][1] - s.lat) ** 2
      if (d < bd) { bd = d; best = i }
    }
    out.push(best)
    from = best
  }
  return out
}

export default function DayMap({ day, activeId, onPick, onPlayStop }: Props) {
  const ref = useRef<MapRef>(null)
  const [style, setStyle] = useState<string | typeof FALLBACK_STYLE>(STYLE)
  const color = dayColor(day.day)

  const stops = useMemo(() => {
    let n = 0
    return day.items.flatMap((it) => {
      if (it.type === 'place') {
        n += 1
        return [{ id: it.place.id, lat: it.place.lat, lng: it.place.lng, label: String(n), emoji: THEME_EMOJI[it.place.category] ?? '📍', name: it.place.name, time: it.start, meal: false }]
      }
      if (it.type === 'meal') {
        return [{ id: `${it.meal}-${it.restaurant.id}`, lat: it.restaurant.lat, lng: it.restaurant.lng, label: '', emoji: it.meal === 'cafe' ? '☕' : '🍽️', name: it.restaurant.name, time: it.start, meal: true }]
      }
      return []
    })
  }, [day])

  const lineCoords = useMemo<[number, number][]>(() => {
    if (day.geometry && day.geometry.length > 1) return day.geometry
    const pts: [number, number][] = stops.map((s) => [s.lng, s.lat])
    const out: [number, number][] = []
    for (let i = 0; i < pts.length - 1; i++) out.push(...curve(pts[i], pts[i + 1], i % 2 ? -0.15 : 0.15))
    return out
  }, [day.geometry, stops])

  const arrows = useMemo(() => stops.slice(0, -1).map((s, i) => {
    const a: [number, number] = [s.lng, s.lat]
    const b: [number, number] = [stops[i + 1].lng, stops[i + 1].lat]
    const c = curve(a, b, i % 2 ? -0.15 : 0.15)
    const mid = c[Math.floor(c.length / 2)]
    const next = c[Math.floor(c.length / 2) + 1]
    return { key: `${s.id}-${i}`, lng: mid[0], lat: mid[1], rot: bearing(mid, next) }
  }), [stops])

  // ---- "Play my day": reveal the route stop by stop with a little traveller
  const [play, setPlay] = useState<number | null>(null) // progress in stops (e.g. 2.4)
  const raf = useRef<number>(0)
  const seq = useMemo(() => {
    const hasHotelStart = !!day.geometry && day.geometry.length > 1
    const pts = (hasHotelStart ? [{ id: 'hotel', lat: day.hotel.lat, lng: day.hotel.lng }] : []).concat(stops.map((s) => ({ id: s.id, lat: s.lat, lng: s.lng })))
    return { pts, idx: stopIndices(lineCoords, pts) }
  }, [day, stops, lineCoords])

  const travelEmoji = useMemo(() => {
    const t = day.items.find((i) => i.type === 'travel')
    return MODE_EMOJI[t?.type === 'travel' ? t.mode : 'walking'] ?? '🚶'
  }, [day])

  const stopPlay = useCallback(() => { cancelAnimationFrame(raf.current); setPlay(null); onPlayStop?.(null) }, [onPlayStop])
  useEffect(() => stopPlay, [day, stopPlay])

  const startPlay = () => {
    if (seq.pts.length < 2) return
    fit()
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const total = seq.pts.length - 1
    const t0 = performance.now()
    let last = -1
    const tick = (now: number) => {
      const raw = (now - t0) / STEP_MS
      const k = Math.min(total, Math.floor(raw))
      const frac = raw - Math.floor(raw)
      // travel for the first 75% of each step, then pause at the stop
      const p = raw >= total ? total : reduce ? k : k + Math.min(1, frac / 0.75)
      setPlay(p)
      const reached = Math.floor(p + 1e-6)
      if (reached !== last) {
        last = reached
        const id = seq.pts[reached]?.id
        onPlayStop?.(id && id !== 'hotel' ? id : null)
      }
      if (raw < total + 0.6) raf.current = requestAnimationFrame(tick)
      else { setPlay(null); onPlayStop?.(null) }
    }
    raf.current = requestAnimationFrame(tick)
  }

  /** Route revealed so far + where the traveller is. */
  const progress = useMemo(() => {
    if (play === null) return null
    const k = Math.floor(play)
    const f = play - k
    const i0 = seq.idx[k] ?? 0
    const i1 = seq.idx[Math.min(k + 1, seq.idx.length - 1)] ?? i0
    const pos = i0 + (i1 - i0) * f
    const whole = Math.floor(pos)
    const a = lineCoords[whole] ?? lineCoords[0]
    const b = lineCoords[Math.min(whole + 1, lineCoords.length - 1)] ?? a
    const t = pos - whole
    const at: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    const shown = new Set(seq.pts.slice(0, k + 1).map((s) => s.id))
    const cur = stops.find((s) => s.id === seq.pts[Math.floor(play + 1e-6)]?.id)
    return { line: [...lineCoords.slice(0, whole + 1), at], at, shown, cur }
  }, [play, seq, lineCoords, stops])

  const fit = useCallback((animate = true) => {
    const m = ref.current
    if (!m || !stops.length) return
    const lngs = stops.map((s) => s.lng)
    const lats = stops.map((s) => s.lat)
    m.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
      { padding: { top: 70, bottom: 50, left: 50, right: 50 }, maxZoom: 14.5, duration: animate ? 700 : 0 })
  }, [stops])

  useEffect(() => { fit() }, [fit])

  const first = stops[0] ?? { lat: day.hotel.lat, lng: day.hotel.lng }

  return (
    <div className="relative h-full min-h-[320px] rounded-2xl overflow-hidden border-2 border-ink bg-teal-soft/40">
      <Map
        ref={ref}
        initialViewState={{ latitude: first.lat, longitude: first.lng, zoom: 12 }}
        mapStyle={style}
        onError={(e) => { if (style === STYLE && /style|Failed to fetch/i.test(String(e.error?.message))) setStyle(FALLBACK_STYLE) }}
        style={{ width: '100%', height: '100%' }}
        attributionControl={{ compact: true }}
        cooperativeGestures
        onLoad={() => fit(false)}
      >
        <Source id="route" type="geojson" data={{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: progress ? progress.line : lineCoords } }}>
          <Layer id="route-casing" type="line" paint={{ 'line-color': '#22306b', 'line-width': 6, 'line-opacity': 0.18 }} layout={{ 'line-cap': 'round', 'line-join': 'round' }} />
          <Layer id="route-line" type="line"
            paint={{ 'line-color': color, 'line-width': 3.5, ...(day.route_estimated ? { 'line-dasharray': [1.6, 1.4] } : {}) }}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }} />
        </Source>
        {!day.geometry && !progress && arrows.map((a) => (
          <Marker key={a.key} latitude={a.lat} longitude={a.lng} rotation={a.rot} rotationAlignment="map">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 12 7 2l5 10-5-3z" fill="#22306b" /></svg>
          </Marker>
        ))}
        <Marker latitude={day.hotel.lat} longitude={day.hotel.lng} anchor="center">
          <div className="text-xl" title="Roughly where to stay">🏨</div>
        </Marker>
        {progress && (
          <Marker latitude={progress.at[1]} longitude={progress.at[0]} anchor="center">
            <div className="w-9 h-9 rounded-full bg-marigold border-2 border-ink grid place-items-center text-lg shadow-[2px_3px_0_#22306b55]" aria-hidden="true">
              {travelEmoji}
            </div>
          </Marker>
        )}
        {stops.filter((s) => !progress || progress.shown.has(s.id)).map((s) => (
          <Marker key={s.id} latitude={s.lat} longitude={s.lng} anchor="bottom"
            onClick={(e) => { e.originalEvent.stopPropagation(); onPick(s.id) }}>
            {s.meal ? (
              <div className={`w-8 h-8 rounded-full border-2 border-ink bg-card grid place-items-center text-base shadow-[2px_3px_0_#22306b33] cursor-pointer ${activeId === s.id ? 'scale-125' : ''}`}
                title={`${s.time} ${s.name}`}>{s.emoji}</div>
            ) : (
              <div className="flex flex-col items-center" title={`${s.time} ${s.name}`}>
                <div className={`pin ${activeId === s.id ? 'active' : ''}`} style={{ background: color }}><span>{s.label}</span></div>
                <span className="mt-1 text-[11px] font-bold bg-card/90 border border-ink/20 rounded px-1 whitespace-nowrap">{s.emoji} {s.time}</span>
              </div>
            )}
          </Marker>
        ))}
      </Map>
      {stops.length > 1 && (
        <button onClick={progress ? stopPlay : startPlay}
          className="absolute left-2 bottom-2 z-10 inline-flex items-center gap-1.5 rounded-full border-2 border-ink bg-marigold px-3 py-1.5 text-sm font-bold shadow-[2px_3px_0_#22306b] cursor-pointer hover:-translate-y-0.5 transition-transform"
          aria-label={progress ? 'Stop the day animation' : 'Play my day: animate today\'s route stop by stop'}>
          {progress ? <Pause size={15} /> : <Play size={15} />}{progress ? 'Stop' : 'Play my day'}
        </button>
      )}
      {progress?.cur && (
        <div className="absolute right-2 bottom-2 z-10 max-w-[60%] rounded-xl border-2 border-ink bg-card px-3 py-1.5 text-sm shadow-[2px_3px_0_#22306b33]" aria-live="polite">
          <b>{progress.cur.time}</b> {progress.cur.emoji} {progress.cur.name}
        </div>
      )}
      {day.route_estimated && (
        <span className="absolute left-2 top-2 text-[11px] font-semibold bg-card/90 border border-ink/20 rounded-md px-1.5 py-0.5">
          Dashed lines show order, not exact roads
        </span>
      )}
    </div>
  )
}

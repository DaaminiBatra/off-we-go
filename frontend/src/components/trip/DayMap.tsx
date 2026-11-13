import { setWorkerUrl } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// Bundlers don't emit MapLibre's worker file on their own; point MapLibre at it explicitly.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Map, { Layer, Marker, Source, type MapRef } from 'react-map-gl/maplibre'
import { THEME_EMOJI } from '../doodles'
import { dayColor } from '../../lib/format'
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
}

export default function DayMap({ day, activeId, onPick }: Props) {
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
        <Source id="route" type="geojson" data={{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: lineCoords } }}>
          <Layer id="route-casing" type="line" paint={{ 'line-color': '#22306b', 'line-width': 6, 'line-opacity': 0.18 }} layout={{ 'line-cap': 'round', 'line-join': 'round' }} />
          <Layer id="route-line" type="line"
            paint={{ 'line-color': color, 'line-width': 3.5, ...(day.route_estimated ? { 'line-dasharray': [1.6, 1.4] } : {}) }}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }} />
        </Source>
        {!day.geometry && arrows.map((a) => (
          <Marker key={a.key} latitude={a.lat} longitude={a.lng} rotation={a.rot} rotationAlignment="map">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 12 7 2l5 10-5-3z" fill="#22306b" /></svg>
          </Marker>
        ))}
        <Marker latitude={day.hotel.lat} longitude={day.hotel.lng} anchor="center">
          <div className="text-xl" title="Roughly where to stay">🏨</div>
        </Marker>
        {stops.map((s) => (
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
      {day.route_estimated && (
        <span className="absolute left-2 top-2 text-[11px] font-semibold bg-card/90 border border-ink/20 rounded-md px-1.5 py-0.5">
          Dashed lines show order, not exact roads
        </span>
      )}
    </div>
  )
}

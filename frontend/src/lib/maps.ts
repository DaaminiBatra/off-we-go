/** Client-side mirror of the backend's Google Maps link rules (used for tests & fallback). */
export const MAX_WAYPOINTS = 8
const MODE: Record<string, string> = { walking: 'walking', public: 'transit', cab: 'driving', car: 'driving' }

export function routeUrls(points: [number, number][], mode: string): string[] {
  if (points.length < 2) return []
  const perLink = MAX_WAYPOINTS + 2
  const urls: string[] = []
  for (let i = 0; i < points.length - 1; i += perLink - 1) {
    const chunk = points.slice(i, i + perLink)
    const p = new URLSearchParams({
      api: '1',
      origin: chunk[0].join(','),
      destination: chunk[chunk.length - 1].join(','),
      travelmode: MODE[mode] ?? 'driving',
    })
    if (chunk.length > 2) p.set('waypoints', chunk.slice(1, -1).map((c) => c.join(',')).join('|'))
    urls.push(`https://www.google.com/maps/dir/?${p.toString()}`)
  }
  return urls
}

/** A gentle curved line between two points (for routes without road geometry). */
export function curve(a: [number, number], b: [number, number], bend = 0.18, steps = 24): [number, number][] {
  const [x1, y1] = a
  const [x2, y2] = b
  const mx = (x1 + x2) / 2
  const my = (y1 + y2) / 2
  const dx = x2 - x1
  const dy = y2 - y1
  const cx = mx - dy * bend
  const cy = my + dx * bend
  const out: [number, number][] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    out.push([
      (1 - t) * (1 - t) * x1 + 2 * (1 - t) * t * cx + t * t * x2,
      (1 - t) * (1 - t) * y1 + 2 * (1 - t) * t * cy + t * t * y2,
    ])
  }
  return out
}

export function bearing(a: [number, number], b: [number, number]): number {
  return (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI
}

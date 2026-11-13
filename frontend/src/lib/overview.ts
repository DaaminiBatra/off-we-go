/**
 * Layout engine for the illustrated trip-overview map and the poster.
 *
 * Pure functions (no React, no DOM) so they are easy to test:
 *  - project lat/lng into a box (equirectangular, corrected for latitude)
 *  - one node per distinct place, one curved edge per journey
 *  - return trips (A→B then B→A) bow to opposite sides; repeats of the same
 *    pair bend further so they never sit on top of each other
 *  - greedy label placement that avoids other labels, nodes and the frame
 */
import { dayColor, MODE_EMOJI } from './format'
import type { Plan } from './types'

export interface Box { x: number; y: number; w: number; h: number }
export interface Pt { x: number; y: number }

export interface ONode {
  id: string
  name: string
  kind: 'origin' | 'city' | 'stop'
  x: number
  y: number
  r: number
  days: number[]          // 0-based trip days spent here
  sub: string             // small caption under the name ("Day 1–2", "Home")
  label: Box & { anchor: 'start' | 'middle' | 'end'; tx: number; ty: number }
}

export interface OEdge {
  id: string
  order: number           // sequence for the draw-in animation
  from: string
  to: string
  day: number             // 0-based
  color: string
  mode: string
  icon: string
  path: string            // SVG quadratic curve
  ctrl: Pt
  a: Pt
  b: Pt
  iconAt: Pt
  angle: number           // tangent at the arrow tip, degrees
  label: string
  labelBox: Box
}

export interface Overview { mode: 'trip' | 'stops'; nodes: ONode[]; edges: OEdge[]; width: number; height: number }

interface RawNode { id: string; name: string; kind: ONode['kind']; lat: number; lng: number; days: Set<number> }
interface RawEdge { from: string; to: string; day: number; mode: string; label: string; short: string }

const FONT = 13
export const textWidth = (s: string, size = FONT) => [...s].length * size * 0.56 + 6

/** "Tue 15 Dec, 18:30" → "6:30 PM" */
export function clock12(local?: string): string {
  const m = local?.match(/(\d{1,2}):(\d{2})/)
  if (!m) return ''
  const h = +m[1]
  return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`
}

export function hm(mins: number): string {
  const h = Math.floor(mins / 60)
  const m = Math.round(mins % 60)
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`
}

function dayRange(days: number[]): string {
  if (!days.length) return ''
  const s = [...days].sort((a, b) => a - b).map((d) => d + 1)
  const runs: string[] = []
  let a = s[0]
  let p = s[0]
  for (const d of [...s.slice(1), Infinity]) {
    if (d === p + 1) { p = d; continue }
    runs.push(a === p ? `${a}` : `${a}–${p}`)
    a = d; p = d
  }
  return `Day ${runs.join(', ')}`
}

/** Distinct cities (or, for a single-city trip, distinct stops) and the journeys between them. */
export function collect(plan: Plan): { mode: Overview['mode']; nodes: RawNode[]; edges: RawEdge[] } {
  const cityIds = new Set(plan.cities.map((c) => c.id))
  if (cityIds.size >= 2 || plan.origin) {
    const nodes = new Map<string, RawNode>()
    if (plan.origin) nodes.set(plan.origin.name, { id: 'origin', name: plan.origin.name, kind: 'origin', lat: plan.origin.lat, lng: plan.origin.lng, days: new Set() })
    for (const c of plan.cities) {
      if (!nodes.has(c.name)) nodes.set(c.name, { id: c.id, name: c.name, kind: 'city', lat: c.lat, lng: c.lng, days: new Set() })
    }
    for (const d of plan.days) nodes.get(d.city)?.days.add(d.day)
    const edges: RawEdge[] = plan.legs
      .filter((l) => nodes.has(l.from) && nodes.has(l.to) && l.from !== l.to)
      .map((l) => ({
        from: nodes.get(l.from)!.id, to: nodes.get(l.to)!.id, day: l.day ?? 0, mode: l.mode,
        label: [`Day ${(l.day ?? 0) + 1}`, clock12(l.depart_local), `→ ${l.to}`, hm(l.minutes)].filter(Boolean).join(' · ').replace(' · →', ' →'),
        short: [`Day ${(l.day ?? 0) + 1}`, clock12(l.depart_local), hm(l.minutes)].filter(Boolean).join(' · '),
      }))
    return { mode: 'trip', nodes: [...nodes.values()], edges }
  }
  // single city, no origin: draw each day's route between its stops
  const nodes = new Map<string, RawNode>()
  const edges: RawEdge[] = []
  for (const d of plan.days) {
    let prev: string | null = null
    let leg: { mode: string; minutes: number } | null = null
    for (const it of d.items) {
      if (it.type === 'travel') { leg = { mode: it.mode, minutes: it.minutes }; continue }
      if (it.type !== 'place') continue
      const p = it.place
      if (!nodes.has(p.id)) nodes.set(p.id, { id: p.id, name: p.name, kind: 'stop', lat: p.lat, lng: p.lng, days: new Set() })
      nodes.get(p.id)!.days.add(d.day)
      if (prev && prev !== p.id) {
        edges.push({ from: prev, to: p.id, day: d.day, mode: leg?.mode ?? 'walking',
          label: `Day ${d.day + 1} · ${clock12(it.start)} → ${p.name}${leg ? ` · ${hm(leg.minutes)}` : ''}`,
          short: `D${d.day + 1} · ${clock12(it.start)}${leg ? ` · ${hm(leg.minutes)}` : ''}` })
      }
      prev = p.id
      leg = null
    }
  }
  return { mode: 'stops', nodes: [...nodes.values()], edges }
}

/**
 * Fit lat/lng into the box. It's an illustration, not a survey map, so one axis
 * may stretch (up to `stretch`×) to use the space instead of leaving a thin strip.
 */
export function project(pts: { lat: number; lng: number }[], box: Box, stretch = 1.8, warp = 1): Pt[] {
  if (!pts.length) return []
  const lat0 = pts.reduce((s, p) => s + p.lat, 0) / pts.length
  const k = Math.cos((lat0 * Math.PI) / 180)
  let xs = pts.map((p) => p.lng * k)
  let ys = pts.map((p) => -p.lat)
  if (warp !== 1 && pts.length > 2) {
    // fisheye around the median: spreads tight clusters, pulls in far outliers
    const med = (a: number[]) => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)]
    const cx = med(xs)
    const cy = med(ys)
    const rs = xs.map((x, i) => Math.hypot(x - cx, ys[i] - cy))
    const R = Math.max(...rs) || 1
    const f = rs.map((r) => (r ? (R * (r / R) ** warp) / r : 1))
    xs = xs.map((x, i) => cx + (x - cx) * f[i])
    ys = ys.map((y, i) => cy + (y - cy) * f[i])
  }
  let [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const minSpan = 0.02
  if (x1 - x0 < minSpan) { const c = (x0 + x1) / 2; x0 = c - minSpan / 2; x1 = c + minSpan / 2 }
  if (y1 - y0 < minSpan) { const c = (y0 + y1) / 2; y0 = c - minSpan / 2; y1 = c + minSpan / 2 }
  const fx = box.w / (x1 - x0)
  const fy = box.h / (y1 - y0)
  const base = Math.min(fx, fy)
  const sx = Math.min(fx, base * stretch)
  const sy = Math.min(fy, base * stretch)
  const ox = box.x + (box.w - (x1 - x0) * sx) / 2
  const oy = box.y + (box.h - (y1 - y0) * sy) / 2
  return xs.map((x, i) => ({ x: ox + (x - x0) * sx, y: oy + (ys[i] - y0) * sy }))
}

/** Nudge nodes that would overlap (e.g. two stops a few metres apart) so stickers stay readable. */
export function separate(pts: Pt[], minDist: number, bounds: Box, iterations = 40): Pt[] {
  const out = pts.map((p) => ({ ...p }))
  for (let it = 0; it < iterations; it++) {
    let moved = false
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const dx = out[j].x - out[i].x
        const dy = out[j].y - out[i].y
        const d = Math.hypot(dx, dy)
        if (d >= minDist) continue
        const ux = d ? dx / d : Math.cos(i + j)
        const uy = d ? dy / d : Math.sin(i + j)
        const push = (minDist - d) / 2
        out[i].x -= ux * push; out[i].y -= uy * push
        out[j].x += ux * push; out[j].y += uy * push
        moved = true
      }
    }
    for (const p of out) {
      p.x = Math.min(bounds.x + bounds.w, Math.max(bounds.x, p.x))
      p.y = Math.min(bounds.y + bounds.h, Math.max(bounds.y, p.y))
    }
    if (!moved) break
  }
  return out
}

export const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))

const inside = (a: Box, f: Box) => a.x >= f.x && a.y >= f.y && a.x + a.w <= f.x + f.w && a.y + a.h <= f.y + f.h

/** Pick the candidate box with no collisions, else the least-bad one. */
export function placeBox(cands: Box[], taken: Box[], frame: Box): number {
  let best = 0
  let bestCost = Infinity
  cands.forEach((c, i) => {
    const cost = taken.reduce((s, t) => s + overlap(c, t), 0) + (inside(c, frame) ? 0 : 1e5) + i * 0.5
    if (cost < bestCost) { bestCost = cost; best = i }
  })
  return best
}

const qAt = (a: Pt, c: Pt, b: Pt, t: number): Pt => ({
  x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * c.x + t * t * b.x,
  y: (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * c.y + t * t * b.y,
})
const qTan = (a: Pt, c: Pt, b: Pt, t: number): Pt => ({
  x: 2 * (1 - t) * (c.x - a.x) + 2 * t * (b.x - c.x),
  y: 2 * (1 - t) * (c.y - a.y) + 2 * t * (b.y - c.y),
})
export const pointOnEdge = (e: Pick<OEdge, 'a' | 'b' | 'ctrl'>, t: number) => qAt(e.a, e.ctrl, e.b, t)

export interface LayoutOpts { width: number; height: number; pad?: number; nodeR?: number; fontSize?: number; compact?: boolean }

export function layout(plan: Plan, opts: LayoutOpts): Overview {
  const { width, height } = opts
  const pad = opts.pad ?? 70
  const fs = opts.fontSize ?? FONT
  const { mode, nodes: raw, edges: rawEdges } = collect(plan)
  const frame: Box = { x: 4, y: 4, w: width - 8, h: height - 8 }
  const side = opts.compact ? 10 : 40
  const inner: Box = { x: pad + side, y: pad, w: width - 2 * pad - 2 * side, h: height - 2 * pad }
  const r = opts.nodeR ?? (mode === 'trip' ? 16 : 12)
  const pts = separate(project(raw, inner, 1.8, mode === 'stops' ? 0.42 : 0.85), r * (mode === 'stops' ? 5.5 : 4.2), inner)

  const nodes: ONode[] = raw.map((n, i) => ({
    id: n.id, name: n.name, kind: n.kind, x: pts[i].x, y: pts[i].y, r,
    days: [...n.days].sort((a, b) => a - b),
    sub: n.kind === 'origin' ? 'Home base' : dayRange([...n.days]),
    label: { x: 0, y: 0, w: 0, h: 0, anchor: 'start', tx: 0, ty: 0 },
  }))
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const taken: Box[] = nodes.map((n) => ({ x: n.x - n.r - 3, y: n.y - n.r - 3, w: 2 * n.r + 6, h: 2 * n.r + 6 }))

  // ---- edges: curved, with direction-aware bends so return trips don't overlap
  const pairCount = new Map<string, number>()
  const edges: OEdge[] = rawEdges.flatMap((e, i) => {
    const A = byId.get(e.from)
    const B = byId.get(e.to)
    if (!A || !B) return []
    const key = [e.from, e.to].sort().join('|')
    const k = pairCount.get(key) ?? 0
    pairCount.set(key, k + 1)
    const dx = B.x - A.x
    const dy = B.y - A.y
    const len = Math.hypot(dx, dy) || 1
    // trim so arrows start/end at the sticker edge, not its centre
    const a = { x: A.x + (dx / len) * (A.r + 4), y: A.y + (dy / len) * (A.r + 4) }
    const b = { x: B.x - (dx / len) * (B.r + 9), y: B.y - (dy / len) * (B.r + 9) }
    // the normal flips with direction, so A→B and B→A bow to opposite sides by default
    const bend = 0.22 * (1 + 0.7 * Math.floor(k / 2))
    const nx = -dy / len
    const ny = dx / len
    const ctrl = { x: (a.x + b.x) / 2 + nx * bend * len, y: (a.y + b.y) / 2 + ny * bend * len }
    const tan = qTan(a, ctrl, b, 1)
    return [{
      id: `e${i}`, order: i, from: e.from, to: e.to, day: e.day, color: dayColor(e.day), mode: e.mode,
      icon: MODE_EMOJI[e.mode] ?? '➜', a, b, ctrl,
      path: `M${a.x.toFixed(1)},${a.y.toFixed(1)} Q${ctrl.x.toFixed(1)},${ctrl.y.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`,
      iconAt: qAt(a, ctrl, b, 0.5),
      angle: (Math.atan2(tan.y, tan.x) * 180) / Math.PI,
      label: opts.compact ? e.short : e.label, labelBox: { x: 0, y: 0, w: 0, h: 0 },
    }]
  })
  for (const e of edges) {
    taken.push({ x: e.iconAt.x - 13, y: e.iconAt.y - 13, w: 26, h: 26 })
    // the route itself is an obstacle too, so labels don't sit on top of lines
    const n = Math.max(6, Math.ceil(Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) / 10))
    for (let k = 1; k < n; k++) {
      const p = qAt(e.a, e.ctrl, e.b, k / n)
      taken.push({ x: p.x - 4, y: p.y - 4, w: 8, h: 8 })
    }
  }

  // ---- node labels: right, left, above, below, and diagonals
  for (const n of nodes) {
    const w = Math.max(textWidth(n.name.length > 26 ? n.name.slice(0, 25) + '…' : n.name, n.kind === 'stop' ? fs : fs + 3), textWidth(n.sub, fs - 1))
    const h = fs * 2.5
    const g = n.r + 7
    const cands: (Box & { anchor: ONode['label']['anchor'] })[] = [
      { x: n.x + g, y: n.y - h / 2, w, h, anchor: 'start' },
      { x: n.x - g - w, y: n.y - h / 2, w, h, anchor: 'end' },
      { x: n.x - w / 2, y: n.y - g - h, w, h, anchor: 'middle' },
      { x: n.x - w / 2, y: n.y + g, w, h, anchor: 'middle' },
      { x: n.x + g * 0.7, y: n.y - g - h * 0.7, w, h, anchor: 'start' },
      { x: n.x + g * 0.7, y: n.y + g * 0.4, w, h, anchor: 'start' },
      { x: n.x - g * 0.7 - w, y: n.y - g - h * 0.7, w, h, anchor: 'end' },
      { x: n.x - g * 0.7 - w, y: n.y + g * 0.4, w, h, anchor: 'end' },
    ]
    const c = cands[placeBox(cands, taken, frame)]
    const tx = c.anchor === 'start' ? c.x : c.anchor === 'end' ? c.x + c.w : c.x + c.w / 2
    n.label = { ...c, tx, ty: c.y + fs + 3 }
    taken.push(c)
  }

  // ---- edge labels: slide along the curve and to either side until they fit
  for (const e of edges) {
    const w = textWidth(e.label, fs - 1) + 8
    const h = fs + 9
    const cands: Box[] = []
    for (const t of [0.5, 0.38, 0.62, 0.28, 0.72]) {
      const p = qAt(e.a, e.ctrl, e.b, t)
      const tn = qTan(e.a, e.ctrl, e.b, t)
      const L = Math.hypot(tn.x, tn.y) || 1
      const nx = -tn.y / L
      const ny = tn.x / L
      for (const off of [24, -24, 42, -42, 64, -64]) {
        const cx = p.x + nx * off
        const cy = p.y + ny * off
        cands.push({ x: cx - w / 2, y: cy - h / 2, w, h })
      }
    }
    e.labelBox = cands[placeBox(cands, taken, frame)]
    taken.push(e.labelBox)
  }

  return { mode, nodes, edges, width, height }
}

/** Deterministic pseudo-random numbers so hand-drawn wobble is stable between renders. */
export function seeded(seed: number) {
  let s = seed % 2147483647 || 1
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
}

/** A wobbly version of a quadratic edge, for the hand-drawn style. */
export function sketchPath(e: Pick<OEdge, 'a' | 'b' | 'ctrl'>, seed: number, amp = 2.2): string {
  const rnd = seeded(seed)
  const pts: Pt[] = []
  for (let i = 0; i <= 16; i++) {
    const p = qAt(e.a, e.ctrl, e.b, i / 16)
    const j = i === 0 || i === 16 ? 0 : amp
    pts.push({ x: p.x + (rnd() - 0.5) * 2 * j, y: p.y + (rnd() - 0.5) * 2 * j })
  }
  return 'M' + pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L')
}

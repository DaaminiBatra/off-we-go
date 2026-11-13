/**
 * Illustrated trip map, drawn as plain SVG so it can be animated in the app
 * and exported as a crisp poster (no map tiles, so no CORS or licence issues).
 *
 * One renderer, four looks:
 *   app         - sticker style used on the trip page (animated)
 *   watercolour - soft washes and blurred ink
 *   sketch      - wobbly double-stroked pencil lines
 *   postcard    - bold stickers, dashed airmail routes
 */
import { useId, useMemo } from 'react'
import { dayColor, MODE_EMOJI, MODE_LABEL, prettyDate } from '../../lib/format'
import { layout, seeded, sketchPath, type ONode, type OEdge, type Overview } from '../../lib/overview'
import type { Plan } from '../../lib/types'
import { THEME_EMOJI } from '../doodles'

export type ArtStyle = 'app' | 'watercolour' | 'sketch' | 'postcard'

const INK = '#22306b'
const PAPER = '#fff6d8'
const CARD = '#fffdf4'
const F = {
  display: "Shrikhand, 'Plus Jakarta Sans Variable', serif",
  body: "'Plus Jakarta Sans Variable', system-ui, sans-serif",
  hand: "Caveat, 'Plus Jakarta Sans Variable', cursive",
}

const clean = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '')
const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

function nodeEmoji(n: ONode, plan: Plan): string {
  if (n.kind === 'origin') return '🏠'
  if (n.kind === 'stop') {
    for (const d of plan.days) for (const it of d.items) if (it.type === 'place' && it.place.id === n.id) return THEME_EMOJI[it.place.category] ?? '📍'
    return '📍'
  }
  return n.days.length > 1 ? '🏕️' : '📍'
}

/** <defs>: arrowheads per edge colour plus the texture filters each style needs. */
function Defs({ uid, ov, style }: { uid: string; ov: Overview; style: ArtStyle }) {
  const colours = [...new Set(ov.edges.map((e) => e.color))]
  return (
    <defs>
      {colours.map((c) => (
        <marker key={c} id={`${uid}-ah-${clean(c)}`} viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          {style === 'sketch'
            ? <path d="M1 1 L8 5 L1 9" fill="none" stroke={INK} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            : <path d="M0 0 L10 5 L0 10 L3 5 Z" fill={c} stroke={INK} strokeWidth="0.8" />}
        </marker>
      ))}
      <filter id={`${uid}-wash`} x="-50%" y="-50%" width="200%" height="200%">
        <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="3" seed="7" />
        <feDisplacementMap in="SourceGraphic" scale="26" />
        <feGaussianBlur stdDeviation="3" />
      </filter>
      <filter id={`${uid}-bleed`} x="-10%" y="-10%" width="120%" height="120%">
        <feTurbulence type="fractalNoise" baseFrequency="0.6" numOctaves="2" seed="3" />
        <feDisplacementMap in="SourceGraphic" scale="3" />
      </filter>
      <filter id={`${uid}-shadow`} x="-20%" y="-20%" width="150%" height="160%">
        <feDropShadow dx="3" dy="4" stdDeviation="0" floodColor={INK} floodOpacity="0.22" />
      </filter>
    </defs>
  )
}

function Edge({ e, i, uid, style, animate, part }: { e: OEdge; i: number; uid: string; style: ArtStyle; animate: boolean; part: 'line' | 'label' }) {
  const delay = { ['--d' as string]: `${0.25 + i * 0.55}s` }
  const marker = `url(#${uid}-ah-${clean(e.color)})`
  const draw = animate ? 'ow-draw' : undefined
  const pop = animate ? 'ow-pop' : undefined
  let line
  if (style === 'sketch') {
    line = (
      <g>
        <path d={sketchPath(e, i * 31 + 7)} fill="none" stroke={e.color} strokeWidth="3" strokeLinecap="round" opacity="0.55" />
        <path d={sketchPath(e, i * 17 + 3, 1.6)} fill="none" stroke={INK} strokeWidth="1.6" strokeLinecap="round" markerEnd={marker} />
      </g>
    )
  } else if (style === 'watercolour') {
    line = (
      <g>
        <path d={e.path} fill="none" stroke={e.color} strokeWidth="7" strokeLinecap="round" opacity="0.55" filter={`url(#${uid}-bleed)`} />
        <path d={e.path} fill="none" stroke={INK} strokeWidth="1.3" strokeLinecap="round" opacity="0.7" markerEnd={marker} />
      </g>
    )
  } else if (style === 'postcard') {
    line = <path d={e.path} fill="none" stroke={e.color} strokeWidth="3.5" strokeDasharray="9 7" strokeLinecap="round" markerEnd={marker} />
  } else {
    line = (
      <g>
        <path d={e.path} fill="none" stroke={CARD} strokeWidth="8" strokeLinecap="round" opacity="0.9" />
        <path d={e.path} pathLength={1} className={draw} style={delay} fill="none" stroke={e.color} strokeWidth="3.5" strokeLinecap="round" markerEnd={marker} />
      </g>
    )
  }
  const lb = e.labelBox
  const labelFont = style === 'sketch' ? F.hand : F.body
  const labelSize = style === 'sketch' ? 16 : 11.5
  if (part === 'line') return (
    <g>
      {line}
      {/* little traveller gliding along the route, so the arrows feel alive */}
      {animate && style === 'app' && (
        <circle r="3.2" fill={INK} opacity="0.7">
          <animateMotion dur="3.2s" begin={`${0.9 + i * 0.55}s`} repeatCount="indefinite" path={e.path} />
        </circle>
      )}
    </g>
  )
  return (
    <g>
      {/* leader line when the label had to move away from its route */}
      {Math.hypot(lb.x + lb.w / 2 - e.iconAt.x, lb.y + lb.h / 2 - e.iconAt.y) > 48 && (
        <line className={pop} style={delay} x1={e.iconAt.x} y1={e.iconAt.y}
          x2={Math.min(lb.x + lb.w, Math.max(lb.x, e.iconAt.x))} y2={Math.min(lb.y + lb.h, Math.max(lb.y, e.iconAt.y))}
          stroke={e.color} strokeWidth="1.5" strokeDasharray="2 3" />
      )}
      <g className={pop} style={delay}>
        <circle cx={e.iconAt.x} cy={e.iconAt.y} r="13" fill={style === 'postcard' ? '#fff' : CARD} stroke={INK} strokeWidth="1.6" />
        <text x={e.iconAt.x} y={e.iconAt.y + 5} fontSize="14" textAnchor="middle">{e.icon}</text>
      </g>
      <g className={pop} style={delay}>
        {style !== 'sketch' && style !== 'watercolour' && (
          <rect x={lb.x} y={lb.y} width={lb.w} height={lb.h} rx={style === 'postcard' ? 3 : 8} fill="#fff" fillOpacity="0.94"
            stroke={e.color} strokeWidth="1.6" strokeDasharray={style === 'postcard' ? '3 2' : undefined} />
        )}
        <text x={lb.x + lb.w / 2} y={lb.y + lb.h / 2 + labelSize * 0.36} fontSize={labelSize} fontFamily={labelFont}
          fontWeight={style === 'sketch' ? 700 : 600} textAnchor="middle" fill={INK}
          {...(style === 'watercolour' || style === 'sketch' ? { stroke: style === 'sketch' ? '#fffef8' : PAPER, strokeWidth: 4, paintOrder: 'stroke' } : {})}>
          {e.label}
        </text>
      </g>
    </g>
  )
}

function Node({ n, plan, uid, style, animate, i }: { n: ONode; plan: Plan; uid: string; style: ArtStyle; animate: boolean; i: number }) {
  const c = n.kind === 'origin' ? INK : dayColor(n.days[0] ?? 0)
  const pop = animate ? 'ow-pop' : undefined
  const delay = { ['--d' as string]: `${i * 0.08}s` }
  const L = n.label
  const nameSize = style === 'sketch' ? 22 : n.kind === 'stop' ? 13 : 16
  const nameFont = style === 'sketch' ? F.hand : style === 'watercolour' ? F.display : F.body
  const rnd = seeded(n.name.length * 13 + i)
  const tilt = style === 'postcard' ? (rnd() - 0.5) * (n.kind === 'stop' ? 2 : 6) : 0
  let mark
  if (style === 'watercolour') {
    mark = (
      <g>
        <circle cx={n.x} cy={n.y} r={n.r * 2.6} fill={c} opacity="0.38" filter={`url(#${uid}-wash)`} />
        <circle cx={n.x} cy={n.y} r={n.r * 0.45} fill={INK} />
      </g>
    )
  } else if (style === 'sketch') {
    const wob = (k: number) => {
      const r2 = seeded(i * 7 + k)
      const pts = Array.from({ length: 13 }, (_, j) => {
        const a = (j / 12) * Math.PI * 2 + k
        const rr = n.r * (0.95 + r2() * 0.16)
        return `${(n.x + Math.cos(a) * rr).toFixed(1)},${(n.y + Math.sin(a) * rr).toFixed(1)}`
      })
      return `M${pts.join(' L')}`
    }
    mark = (
      <g>
        <circle cx={n.x} cy={n.y} r={n.r * 0.85} fill={c} opacity="0.35" />
        <path d={wob(0)} fill="none" stroke={INK} strokeWidth="1.6" />
        <path d={wob(1.3)} fill="none" stroke={INK} strokeWidth="1" opacity="0.6" />
        <text x={n.x} y={n.y + 5} fontSize="14" textAnchor="middle">{nodeEmoji(n, plan)}</text>
      </g>
    )
  } else {
    mark = (
      <g filter={style === 'postcard' ? `url(#${uid}-shadow)` : undefined}>
        <circle cx={n.x} cy={n.y} r={n.r + (style === 'postcard' ? 4 : 0)} fill={style === 'postcard' ? '#fff' : CARD} stroke={INK} strokeWidth="2" />
        <circle cx={n.x} cy={n.y} r={n.r - 4} fill={c} />
        <text x={n.x} y={n.y + 5} fontSize={n.r} textAnchor="middle">{nodeEmoji(n, plan)}</text>
      </g>
    )
  }
  return (
    <g className={pop} style={delay}>
      {mark}
      <g transform={tilt ? `rotate(${tilt.toFixed(1)} ${L.x + L.w / 2} ${L.y + L.h / 2})` : undefined}>
        {style === 'postcard' && (
          <rect x={L.x - 6} y={L.y - 2} width={L.w + 12} height={L.h + 4} rx="6" fill="#fff" stroke={INK} strokeWidth="1.8" filter={`url(#${uid}-shadow)`} />
        )}
        {style === 'app' && <rect x={L.x - 4} y={L.y} width={L.w + 8} height={L.h} rx="6" fill={CARD} fillOpacity="0.85" />}
        <text x={L.tx} y={L.ty} textAnchor={L.anchor} fontFamily={nameFont} fontSize={nameSize} fontWeight={800} fill={INK}
          {...(style === 'watercolour' || style === 'sketch' ? { stroke: style === 'sketch' ? '#fffef8' : PAPER, strokeWidth: 4, paintOrder: 'stroke' } : {})}>
          {trunc(n.name, 26)}
        </text>
        <text x={L.tx} y={L.ty + nameSize * 0.95} textAnchor={L.anchor} fontFamily={F.hand} fontSize={style === 'sketch' ? 17 : 15} fill={INK} opacity="0.8">
          {n.sub}
        </text>
      </g>
    </g>
  )
}

/** The map itself; draws into a <g> so the poster can position it. */
export function OverviewMap({ plan, width, height, style, animate = false, idPrefix }:
  { plan: Plan; width: number; height: number; style: ArtStyle; animate?: boolean; idPrefix?: string }) {
  const rid = useId()
  const uid = idPrefix ?? `ow${clean(rid)}`
  const compact = width < 560
  const ov = useMemo(() => layout(plan, { width, height, compact, pad: compact ? 34 : style === 'sketch' ? 70 : 60, fontSize: style === 'sketch' ? 15 : 13 }),
    [plan, width, height, style, compact])
  return (
    <g>
      <Defs uid={uid} ov={ov} style={style} />
      {ov.edges.map((e, i) => <Edge key={e.id} e={e} i={i} uid={uid} style={style} animate={animate} part="line" />)}
      {ov.nodes.map((n, i) => <Node key={n.id} n={n} i={i} plan={plan} uid={uid} style={style} animate={animate} />)}
      {ov.edges.map((e, i) => <Edge key={`${e.id}-l`} e={e} i={i} uid={uid} style={style} animate={animate} part="label" />)}
    </g>
  )
}

/* ------------------------------------------------------------------ poster */

export const POSTER_W = 1200
export const POSTER_H = 1697 // A4 proportions, so the PDF prints edge to edge

const BG: Record<Exclude<ArtStyle, 'app'>, string> = { watercolour: '#fbf4e4', sketch: '#fffef8', postcard: '#fff6d8' }

/** Break long titles ("6 days in A → B → C") into two balanced lines. */
export function splitTitle(t: string): string[] {
  if (t.length <= 24) return [t]
  const words = t.split(' ')
  let best = [t]
  let bestDiff = Infinity
  for (let i = 1; i < words.length; i++) {
    let a = words.slice(0, i).join(' ')
    let b = words.slice(i).join(' ')
    if (b.startsWith('→')) { a += ' →'; b = b.slice(1).trim() } // keep arrows at line ends
    if (a.endsWith('→ →')) continue
    const diff = Math.abs(a.length - b.length)
    if (diff < bestDiff) { bestDiff = diff; best = [a, b] }
  }
  return best
}

function highlights(plan: Plan, day: number, n = 2): string {
  const d = plan.days[day]
  return d.items.flatMap((i) => (i.type === 'place' ? [i.place.name] : [])).slice(0, n).join(', ')
}

/** Full poster: title, illustrated map, day legend with highlights, transport key, attribution. */
export function Poster({ plan, style, svgRef }: { plan: Plan; style: Exclude<ArtStyle, 'app'>; svgRef?: React.Ref<SVGSVGElement> }) {
  const uid = `poster-${style}`
  const modes = [...new Set(plan.legs.map((l) => l.mode))]
  const many = plan.days.length > 7
  const shown = plan.days.slice(0, 14)
  const rowH = many ? 30 : 40
  const rows = many ? Math.ceil(shown.length / 2) : shown.length
  const MAP_TOP = 300
  const footer = modes.length ? 150 : 110
  const legendTop = POSTER_H - footer - rows * rowH - 20
  const mapH = legendTop - 70 - MAP_TOP
  const SCALE = 1.5 // poster is bigger than the screen map; scale stickers & text up together
  const titleFont = style === 'sketch' ? F.hand : F.display
  const titleLines = splitTitle(plan.title)
  const longest = Math.max(...titleLines.map((l) => l.length))
  const titleSize = Math.min(80, 780 / (longest * (style === 'sketch' ? 0.45 : 0.6)))
  const dates = `${prettyDate(plan.dates.start)} – ${prettyDate(plan.dates.end)}`
  const who = `${plan.group_size} ${plan.group_size === 1 ? 'traveller' : 'travellers'}${plan.origin ? ` · from ${plan.origin.name}` : ''}`
  const rnd = seeded(plan.title.length)

  return (
    <svg ref={svgRef} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${POSTER_W} ${POSTER_H}`} width={POSTER_W} height={POSTER_H}
      role="img" aria-label={`Poster of ${plan.title}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
      <defs>
        <filter id={`${uid}-grain`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="4" />
          <feColorMatrix values="0 0 0 0 0.45  0 0 0 0 0.33  0 0 0 0 0.12  0 0 0 0.09 0" />
        </filter>
        <filter id={`${uid}-bigwash`} x="-30%" y="-30%" width="160%" height="160%">
          <feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="3" seed="11" />
          <feDisplacementMap in="SourceGraphic" scale="90" />
          <feGaussianBlur stdDeviation="8" />
        </filter>
        <pattern id={`${uid}-lines`} width="40" height="34" patternUnits="userSpaceOnUse">
          <path d="M0 33.5 H40" stroke="#9fc5e8" strokeWidth="1" />
        </pattern>
        <pattern id={`${uid}-airmail`} width="44" height="44" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="11" height="44" fill="#e84a5f" /><rect x="22" width="11" height="44" fill="#2f6fd6" />
        </pattern>
      </defs>

      {/* ---- paper */}
      <rect width={POSTER_W} height={POSTER_H} fill={BG[style]} />
      {style === 'watercolour' && (
        <g opacity="0.5">
          <ellipse cx="160" cy="180" rx="260" ry="190" fill="#ffd27a" filter={`url(#${uid}-bigwash)`} />
          <ellipse cx="1080" cy="1050" rx="280" ry="220" fill="#9edbd2" filter={`url(#${uid}-bigwash)`} />
          <ellipse cx="900" cy="300" rx="200" ry="140" fill="#ffc2ca" filter={`url(#${uid}-bigwash)`} />
        </g>
      )}
      {style === 'sketch' && (
        <g>
          <rect width={POSTER_W} height={POSTER_H} fill={`url(#${uid}-lines)`} opacity="0.6" />
          <path d="M96 0 V1697" stroke="#f08a8a" strokeWidth="2" />
          {/* compass doodle */}
          <g transform="translate(1080 1110)" stroke={INK} strokeWidth="2" fill="none">
            <circle r="38" /><path d="M0 -50 L9 0 L0 50 L-9 0 Z" /><text y="-58" fontFamily={F.hand} fontSize="22" textAnchor="middle" fill={INK} stroke="none">N</text>
          </g>
        </g>
      )}
      {style === 'postcard' && (
        <g>
          <rect x="0" y="0" width={POSTER_W} height={POSTER_H} fill={`url(#${uid}-airmail)`} />
          <rect x="26" y="26" width={POSTER_W - 52} height={POSTER_H - 52} rx="14" fill={BG.postcard} />
          {/* stamp */}
          <g transform={`translate(${POSTER_W - 210} 60) rotate(${(rnd() * 6 - 3).toFixed(1)} 75 90)`}>
            <rect width="150" height="180" fill="#fff" stroke={INK} strokeWidth="2" strokeDasharray="4 5" />
            <rect x="12" y="12" width="126" height="130" fill="#c9ece6" />
            <text x="75" y="98" fontSize="62" textAnchor="middle">{plan.legs.some((l) => l.mode === 'flight') ? '✈️' : '🏔️'}</text>
            <text x="75" y="166" fontFamily={F.body} fontWeight="800" fontSize="15" textAnchor="middle" fill={INK}>OFF WE GO</text>
          </g>
          {/* postmark */}
          <g transform={`translate(${POSTER_W - 300} 230) rotate(-12)`} fill="none" stroke={INK} strokeWidth="2" opacity="0.6">
            <circle r="62" /><circle r="48" />
            <text y="5" fontFamily={F.body} fontSize="14" fontWeight="700" textAnchor="middle" fill={INK} stroke="none">{prettyDate(plan.dates.start)}</text>
            <path d="M70 -14 q20 -10 40 0 t40 0 t40 0 M70 6 q20 -10 40 0 t40 0 t40 0" />
          </g>
        </g>
      )}

      {/* ---- title block */}
      <text fontFamily={titleFont} fontSize={titleSize} fontWeight={700} fill={INK}>
        {titleLines.map((l, i) => <tspan key={l} x="110" y={70 + titleSize * (i + 1) * 1.05}>{l}</tspan>)}
      </text>
      <text x="112" y={90 + titleSize * titleLines.length * 1.05 + 30} fontFamily={F.hand} fontSize="34" fill={INK}>{dates} · {who}</text>

      {/* ---- map */}
      <g transform={`translate(60 ${MAP_TOP})`}>
        {style === 'watercolour' && <rect x="20" y="0" width="1040" height={mapH} rx="40" fill="#fff" opacity="0.35" filter={`url(#${uid}-bigwash)`} />}
        {style === 'postcard' && <rect x="20" y="0" width="1040" height={mapH} rx="20" fill="#fffdf4" stroke={INK} strokeWidth="2" />}
        <g transform={`scale(${SCALE})`}>
          <OverviewMap plan={plan} width={1080 / SCALE} height={mapH / SCALE} style={style} idPrefix={`${uid}-map`} />
        </g>
      </g>

      {/* ---- legend: one colour + number per day, with highlights */}
      <text x="110" y={legendTop - 14} fontFamily={style === 'sketch' ? F.hand : F.display} fontSize="30" fill={INK}>Day by day</text>
      {shown.map((d, i) => {
        const col = many ? i % 2 : 0
        const row = many ? Math.floor(i / 2) : i
        const x = 110 + col * 520
        const y = legendTop + 18 + row * rowH
        const hl = highlights(plan, i, many ? 1 : 2)
        return (
          <g key={d.day}>
            <circle cx={x + 14} cy={y} r="14" fill={dayColor(d.day)} stroke={INK} strokeWidth="1.8" />
            <text x={x + 14} y={y + 5} fontFamily={F.body} fontWeight="800" fontSize="14" textAnchor="middle" fill={INK}>{d.day + 1}</text>
            <text x={x + 38} y={y + 6} fontFamily={F.body} fontSize={many ? 15 : 18} fill={INK}>
              <tspan fontWeight="800">{prettyDate(d.date)} · {d.city}</tspan>
              {hl && <tspan fill="#55608f">{`  ${trunc(hl, many ? 26 : 52)}`}</tspan>}
            </text>
          </g>
        )
      })}

      {/* ---- transport key */}
      {modes.length > 0 && (
        <text x="110" y={POSTER_H - 110} fontFamily={F.body} fontSize="18" fill={INK}>
          <tspan fontWeight="800">Getting around: </tspan>
          {modes.map((m) => `${MODE_EMOJI[m] ?? ''} ${MODE_LABEL[m] ?? m}`).join('    ')}
        </text>
      )}

      {/* ---- attribution (required by OpenStreetMap's licence) */}
      <line x1="110" x2={POSTER_W - 110} y1={POSTER_H - 86} y2={POSTER_H - 86} stroke={INK} strokeOpacity="0.25" />
      <text x="110" y={POSTER_H - 58} fontFamily={F.body} fontSize="15" fill="#55608f">
        Place data © OpenStreetMap contributors (ODbL) and Wikipedia · Travel times are estimates
      </text>
      <text x={POSTER_W - 110} y={POSTER_H - 58} fontFamily={F.hand} fontSize="24" textAnchor="end" fill={INK}>made with Off We Go ✿</text>

      {style !== 'sketch' && <rect width={POSTER_W} height={POSTER_H} filter={`url(#${uid}-grain)`} opacity="0.9" pointerEvents="none" />}
    </svg>
  )
}

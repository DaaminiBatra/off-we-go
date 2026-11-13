/**
 * "Does it actually plan better?" - results of the evaluation harness
 * (backend/app/eval). Reads a static JSON snapshot so the page is instant.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Note } from '../components/ui'

interface Summary {
  n: number; any: number; any_core: number; rates: Record<string, number>
  violations_per_trip: number; pref_satisfaction: number; mean_match: number; places_per_day: number
}
interface CaseCheck { violations: Record<string, string[]>; flags: Record<string, boolean>; any: boolean; metrics: { places: number; per_day: number; pref_satisfaction: number; cost_per_person: number } }
interface Case { id: string; cities: string[]; days: number; pace: string; food: string; transport: string; budget: number; international: boolean; budget_status?: string; offwego: CaseCheck; llm?: CaseCheck; llm_error?: string }
interface Results {
  generated_at: string; model: string | null; n_cases: number; n_paired: number; llm_failures: number
  categories: string[]; core: string[]; offwego: Summary; llm: Summary | null
  examples: { trip: string; cities: string[]; category: string; message: string }[]; cases: Case[]
}

// validated categorical pair (light surface): identity is also carried by legend + direct labels
const OW = '#1e9c8f'
const LLM = '#e05a6c'

const CAT: Record<string, { label: string; help: string }> = {
  closed: { label: 'Visits a closed place', help: 'A stop scheduled outside its opening hours on that weekday.' },
  travel: { label: 'Impossible timing', help: "Not enough time to travel between stops, overlapping stops, or stops before you've even arrived." },
  budget: { label: 'Over budget', help: 'Per person: stay + intercity + tickets + meals + local rides above the maximum.' },
  overpacked: { label: 'Overpacked day', help: 'More activities or strenuous stops than the chosen pace, or a stop squeezed under 60% of its time.' },
  diet: { label: 'Wrong food for diet', help: 'A non-veg restaurant for a vegetarian or Jain traveller.' },
  invented: { label: 'Made-up place', help: "An id that isn't in the city's data." },
  repeat: { label: 'Same place twice', help: 'One place visited on two different days.' },
  avoid: { label: "Ignores a dislike", help: 'A place matching something the traveller asked to avoid.' },
}

const pct = (x: number) => `${Math.round(x * 100)}%`

function Hero({ r }: { r: Results }) {
  const llm = r.llm!
  return (
    <div className="grid sm:grid-cols-2 gap-4 mt-8">
      {[{ who: 'LLM-only planner', v: llm.any_core, c: LLM, sub: `${llm.violations_per_trip.toFixed(1)} problems per trip on average` },
        { who: 'Off We Go', v: r.offwego.any_core, c: OW, sub: `${r.offwego.violations_per_trip.toFixed(1)} problems per trip on average` }].map((x) => (
        <div key={x.who} className="sticker p-5 !bg-card">
          <p className="flex items-center gap-2 font-bold"><span className="w-3 h-3 rounded-sm" style={{ background: x.c }} />{x.who}</p>
          <p className="font-display text-6xl mt-2">{pct(x.v)}</p>
          <p className="text-ink-soft">of plans broke a core rule (closed place, impossible timing, budget or pace)</p>
          <p className="text-sm text-ink-faint mt-1">{x.sub}</p>
        </div>
      ))}
    </div>
  )
}

/** Grouped horizontal bars: one row per rule, both planners, values labelled at the bar end. */
function RuleChart({ r }: { r: Results }) {
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null)
  const rows = r.categories
  const W = 760
  const labelW = 190
  const barH = 13
  const gap = 2
  const rowH = barH * 2 + gap + 18
  const H = rows.length * rowH + 30
  const max = Math.max(0.05, ...rows.flatMap((c) => [r.offwego.rates[c], r.llm!.rates[c]]))
  const scale = (v: number) => ((W - labelW - 60) * v) / max
  const ticks = [0, max / 2, max].map((t) => Math.round(t * 100) / 100)
  return (
    <figure className="sticker !bg-card p-4 sm:p-5 mt-8 relative">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-2xl">Share of trips with each mistake</h2>
        <span className="flex gap-4 text-sm" aria-hidden="true">
          <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm" style={{ background: LLM }} />LLM-only</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm" style={{ background: OW }} />Off We Go</span>
        </span>
      </figcaption>
      <div className="overflow-x-auto mt-3">
        <svg viewBox={`0 0 ${W} ${H}`} className="min-w-[560px] w-full" role="img" aria-label="Bar chart comparing violation rates per rule; the table below has the same numbers">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={labelW + scale(t)} x2={labelW + scale(t)} y1={0} y2={H - 24} stroke="#22306b" strokeOpacity="0.1" />
              <text x={labelW + scale(t)} y={H - 8} fontSize="11" textAnchor="middle" fill="#55608f">{pct(t)}</text>
            </g>
          ))}
          {rows.map((c, i) => {
            const y = i * rowH + 6
            return (
              <g key={c}>
                <text x={labelW - 10} y={y + barH + 4} fontSize="13" fontWeight="600" textAnchor="end" fill="#22306b">
                  {CAT[c]?.label ?? c}{r.core.includes(c) ? ' *' : ''}
                </text>
                {[{ who: 'LLM-only', v: r.llm!.rates[c], col: LLM, dy: 0 }, { who: 'Off We Go', v: r.offwego.rates[c], col: OW, dy: barH + gap }].map((b) => (
                  <g key={b.who}
                    onMouseMove={(e) => {
                      const box = (e.currentTarget.ownerSVGElement!.parentElement!.parentElement as HTMLElement).getBoundingClientRect()
                      setTip({ x: e.clientX - box.left, y: e.clientY - box.top, text: `${b.who}: ${pct(b.v)} of ${b.who === 'Off We Go' ? r.offwego.n : r.llm!.n} trips · ${CAT[c]?.help ?? ''}` })
                    }}
                    onMouseLeave={() => setTip(null)}>
                    <rect x={labelW} y={y + b.dy - 1} width={W - labelW} height={barH + 2} fill="transparent" />
                    <rect x={labelW} y={y + b.dy} width={Math.max(b.v > 0 ? 4 : 0, scale(b.v))} height={barH} rx="4" fill={b.col} />
                    <text x={labelW + scale(b.v) + 6} y={y + b.dy + barH - 2} fontSize="11.5" fill="#22306b">{pct(b.v)}</text>
                  </g>
                ))}
              </g>
            )
          })}
        </svg>
      </div>
      {tip && (
        <div className="absolute pointer-events-none z-10 max-w-xs rounded-lg border-2 border-ink bg-card px-3 py-2 text-xs shadow-[2px_3px_0_#22306b33]"
          style={{ left: Math.min(tip.x + 12, 520), top: tip.y + 12 }}>{tip.text}</div>
      )}
      <p className="text-xs text-ink-faint mt-2">* the four core rules. Hover a bar for what it measures.</p>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-semibold text-teal">Show as a table</summary>
        <table className="mt-2 w-full text-left">
          <thead><tr className="border-b border-ink/20"><th className="py-1">Rule</th><th>LLM-only</th><th>Off We Go</th></tr></thead>
          <tbody>{rows.map((c) => <tr key={c} className="border-b border-ink/10"><td className="py-1">{CAT[c]?.label ?? c}</td><td>{pct(r.llm!.rates[c])}</td><td>{pct(r.offwego.rates[c])}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  )
}

function Quality({ r }: { r: Results }) {
  const items = [
    { k: 'Preference satisfaction', d: 'How close the chosen places get to the best possible picks for this traveller (100% = the ideal set).', a: r.llm!.pref_satisfaction, b: r.offwego.pref_satisfaction, f: pct },
    { k: 'Average match of a stop', d: "How well each chosen place fits the traveller's hearts.", a: r.llm!.mean_match, b: r.offwego.mean_match, f: pct },
    { k: 'Places per day', d: 'More is not always better: it has to fit the pace.', a: r.llm!.places_per_day, b: r.offwego.places_per_day, f: (x: number) => x.toFixed(1) },
  ]
  return (
    <div className="grid md:grid-cols-3 gap-4 mt-6">
      {items.map((x) => (
        <div key={x.k} className="sticker !bg-card p-4">
          <p className="font-bold">{x.k}</p>
          <p className="text-xs text-ink-soft mb-3">{x.d}</p>
          {[{ who: 'LLM-only', v: x.a, c: LLM }, { who: 'Off We Go', v: x.b, c: OW }].map((y) => (
            <p key={y.who} className="flex items-center justify-between py-0.5">
              <span className="flex items-center gap-1.5 text-sm"><span className="w-3 h-3 rounded-sm" style={{ background: y.c }} />{y.who}</span>
              <span className="font-display text-xl">{x.f(y.v)}</span>
            </p>
          ))}
        </div>
      ))}
    </div>
  )
}

export default function Results() {
  const [r, setR] = useState<Results | null>(null)
  const [err, setErr] = useState(false)
  useEffect(() => { fetch('/eval-results.json').then((x) => x.json()).then(setR).catch(() => setErr(true)) }, [])
  const date = useMemo(() => r && new Date(r.generated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }), [r])

  if (err) return <main className="max-w-xl mx-auto px-5 py-20 text-center"><h1 className="font-display text-3xl">No results yet</h1><p className="text-ink-soft mt-2">The evaluation hasn't been published.</p></main>
  if (!r || !r.llm) return <main className="max-w-5xl mx-auto px-5 py-10 animate-pulse" aria-busy="true"><div className="h-12 w-2/3 bg-paper-deep rounded-xl" /></main>

  return (
    <main className="max-w-5xl mx-auto px-5 pt-8 pb-14">
      <Note>the honest test</Note>
      <h1 className="font-display text-4xl sm:text-5xl leading-tight">Does it actually plan better than asking a chatbot?</h1>
      <p className="mt-3 text-lg text-ink-soft max-w-3xl">
        {r.n_paired} test trips, from one-day Rishikesh getaways to five-day multi-city and Bangkok trips.
        Both planners got exactly the same places, opening hours, prices, days and budget. One plans with an optimizer,
        the other is {r.model ?? 'an LLM'} planning on its own. The same checker judged both.
      </p>
      <Hero r={r} />
      <RuleChart r={r} />
      <h2 className="font-display text-2xl mt-10">Do the plans fit the traveller?</h2>
      <Quality r={r} />

      {r.examples.length > 0 && (
        <section className="mt-10">
          <h2 className="font-display text-2xl">Real mistakes from the LLM-only plans</h2>
          <ul className="mt-3 grid md:grid-cols-2 gap-3">
            {r.examples.map((e) => (
              <li key={e.category} className="sticker !bg-card p-3">
                <p className="text-xs font-bold text-ink-soft">{CAT[e.category]?.label} · trip {e.trip} ({e.cities.join(' → ')})</p>
                <p className="mt-1">{e.message}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-10 grid md:grid-cols-2 gap-6 text-sm">
        <div>
          <h2 className="font-display text-2xl">How the test works</h2>
          <ul className="mt-2 space-y-1.5 list-disc pl-5">
            <li>{r.n_cases} trips generated with a fixed seed: 1–5 days, every pace, diet and transport mode, generous and tight budgets, dates across a whole year so weekly closures matter.</li>
            <li>The LLM gets the full candidate list with hours, durations, prices and coordinates, plus the same usable hours each day.</li>
            <li>Travel times for checking both plans come from one shared distance model, so neither planner is judged by its own maths.</li>
            <li>{r.cases.filter((c) => c.budget_status && c.budget_status !== 'ok').length} trips have a budget below the cheapest possible version of that trip, so any plan goes over. Off We Go warns about these before you start; that's all of its budget misses.</li>
            <li>{r.llm_failures > 0 ? `${r.llm_failures} LLM replies failed (rate limit or broken JSON) and are left out of both sides.` : 'Every LLM reply was usable.'}</li>
          </ul>
        </div>
        <div>
          <h2 className="font-display text-2xl">Limits, honestly</h2>
          <ul className="mt-2 space-y-1.5 list-disc pl-5">
            <li>Uses the four cities with hand-checked data, so the checker knows the true hours and prices.</li>
            <li>One LLM ({r.model ?? 'free tier'}), one prompt, one run. A bigger model or a cleverer prompt may do better.</li>
            <li>Preference satisfaction uses Off We Go's own scoring of how well a place fits, so read it as a guide.</li>
          </ul>
          <p className="mt-3 text-ink-faint">Run on {date}. Code: backend/app/eval in the GitHub repo.</p>
        </div>
      </section>

      <details className="mt-8 text-sm">
        <summary className="cursor-pointer font-semibold text-teal">All {r.cases.length} trips</summary>
        <div className="overflow-x-auto mt-2">
          <table className="w-full text-left">
            <thead><tr className="border-b border-ink/20"><th className="py-1 pr-2">Trip</th><th>Cities</th><th>Days</th><th>Pace</th><th>LLM-only problems</th><th>Off We Go problems</th></tr></thead>
            <tbody>
              {r.cases.map((c) => {
                const count = (x?: CaseCheck) => x ? Object.values(x.violations).reduce((s, m) => s + m.length, 0) : null
                return (
                  <tr key={c.id} className="border-b border-ink/10">
                    <td className="py-1 pr-2">{c.id}</td><td>{c.cities.join(' → ')}</td><td>{c.days}</td><td>{c.pace}</td>
                    <td>{c.llm_error ? 'failed' : count(c.llm)}</td><td>{count(c.offwego)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </details>
      <div className="mt-10"><Link to="/plan"><Button>Plan a trip</Button></Link></div>
    </main>
  )
}

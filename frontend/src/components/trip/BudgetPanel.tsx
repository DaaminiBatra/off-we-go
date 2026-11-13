import { useState } from 'react'
import { money } from '../../lib/format'
import type { Plan } from '../../lib/types'
import { Chip } from '../ui'

const CATS: { key: string; label: string; color: string }[] = [
  { key: 'intercity', label: 'Getting there & between cities', color: '#7a8cff' },
  { key: 'stay', label: 'Stay', color: '#1e9c8f' },
  { key: 'food', label: 'Food', color: '#ffb31f' },
  { key: 'activities', label: 'Tickets & activities', color: '#ff7a8a' },
  { key: 'local_transport', label: 'Local rides', color: '#8bc34a' },
]

export default function BudgetPanel({ plan }: { plan: Plan }) {
  const b = plan.budget
  const currencies = [b.currency, ...plan.local_currencies.filter((c) => c !== b.currency)]
  const [cur, setCur] = useState(b.currency)
  const rate = cur === b.currency ? 1 : plan.fx.rates[cur] ?? 1
  const fmt = (v: number) => money(v * rate, cur)
  const pct = Math.min(100, (b.total / b.max) * 100)
  const over = b.total > b.max

  return (
    <section className="sticker p-5" aria-labelledby="budget-h">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id="budget-h" className="font-display text-xl">Budget per person</h2>
          <p className="text-sm text-ink-soft">Estimates. Not a ledger, just a reality check.</p>
        </div>
        {currencies.length > 1 && (
          <div className="flex gap-1" role="group" aria-label="Show amounts in">
            {currencies.map((c) => <Chip key={c} selected={c === cur} onClick={() => setCur(c)} className="!px-2.5 !py-1 text-xs">{c}</Chip>)}
          </div>
        )}
      </div>

      <p className="mt-4 flex items-baseline gap-2">
        <span className="font-display text-3xl">{fmt(b.total)}</span>
        <span className="text-ink-soft">of {fmt(b.max)}</span>
      </p>
      <div className="mt-2 h-3 rounded-full bg-paper-deep border border-ink/20 overflow-hidden" role="meter"
        aria-valuemin={0} aria-valuemax={b.max} aria-valuenow={b.total} aria-label="Spend against budget">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: over ? '#ff7a8a' : '#1e9c8f' }} />
      </div>

      <ul className="mt-5 space-y-2.5">
        {CATS.map((c) => {
          const v = b.per_person[c.key] ?? 0
          return (
            <li key={c.key} className="text-sm">
              <div className="flex justify-between gap-2"><span>{c.label}</span><span className="font-bold tabular-nums">{fmt(v)}</span></div>
              <div className="h-1.5 mt-1 rounded-full bg-paper-deep overflow-hidden">
                <div className="h-full" style={{ width: `${b.total ? (v / b.total) * 100 : 0}%`, background: c.color }} />
              </div>
            </li>
          )
        })}
      </ul>

      <p className="mt-4 text-sm bg-paper-deep/70 rounded-xl px-3 py-2">
        Your daily spend for food, tickets and rides is about <b>{fmt(b.per_day_flexible)}</b> after travel and {b.nights} night{b.nights === 1 ? '' : 's'} of {b.stay_tier === 'nice' ? 'nice' : b.stay_tier === 'mid' ? 'comfortable' : 'budget'} stays.
      </p>
      {cur !== b.currency && <p className="mt-2 text-xs text-ink-faint">Rates: {plan.fx.source}.</p>}
      <p className="mt-2 text-xs text-ink-faint">Travel between cities and flights are estimates from distance, not live fares.</p>
    </section>
  )
}

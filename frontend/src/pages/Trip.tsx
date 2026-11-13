import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { BookOpen, Check, Link2, Navigation, Plus, RotateCcw, X } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Mountains, RouteDivider } from '../components/doodles'
import BudgetPanel from '../components/trip/BudgetPanel'
import { ChatButton, ChatDrawer, LivePanel, PlanB, StoryModal, SurpriseCard, WhatsOn } from '../components/trip/Extras'
import Timeline, { type TimelineActions } from '../components/trip/Timeline'
import { PosterModal, TripOverview } from '../components/trip/Overview'
import { Button, Chip, Note } from '../components/ui'
import { api } from '../lib/api'
import { dayColor, duration, prettyDate, WEATHER } from '../lib/format'
import { useTrip } from '../lib/store'
import type { Meal, Overrides, Plan, Restaurant, TripRequest } from '../lib/types'

const DayMap = lazy(() => import('../components/trip/DayMap'))

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
const MEALS: { key: Meal; label: string }[] = [
  { key: 'breakfast', label: '🍳 Breakfast' }, { key: 'lunch', label: '🍛 Lunch' },
  { key: 'dinner', label: '🍲 Dinner' }, { key: 'cafe', label: '☕ Café' },
]

/** Remove a place id from every override list (before re-adding it somewhere). */
function scrub(o: Overrides, id: string) {
  o.excluded = o.excluded.filter((x) => x !== id)
  o.must_include = o.must_include.filter((x) => x !== id)
  for (const k of Object.keys(o.pinned)) o.pinned[+k] = o.pinned[+k].filter((x) => x !== id)
  for (const k of Object.keys(o.day_orders)) o.day_orders[+k] = o.day_orders[+k].filter((x) => x !== id)
}

const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m }

function Toast({ msg, onClose }: { msg: string; onClose: () => void }) {
  useEffect(() => { const t = setTimeout(onClose, 5000); return () => clearTimeout(t) }, [msg, onClose])
  return (
    <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
      className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 rounded-xl border-2 border-ink bg-ink text-paper shadow-[3px_4px_0_#ffb31f] px-4 py-3 flex items-center gap-3 max-w-[92vw]" role="status">
      <span>{msg}</span>
      <button onClick={onClose} aria-label="Dismiss" className="cursor-pointer"><X size={16} /></button>
    </motion.div>
  )
}

function AddStop({ plan, dayIndex, onAdd, onClose }: { plan: Plan; dayIndex: number; onAdd: (id: string) => void; onClose: () => void }) {
  const day = plan.days[dayIndex]
  const ideas = plan.left_out.filter((l) => l.city === day.city)
  return (
    <motion.div className="fixed inset-0 z-40 bg-ink/30" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.aside
        role="dialog" aria-modal="true" aria-labelledby="add-h"
        initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', damping: 26, stiffness: 260 }}
        onClick={(e) => e.stopPropagation()}
        className="absolute right-0 top-0 h-full w-full max-w-md bg-paper border-l-2 border-ink p-5 overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <h2 id="add-h" className="font-display text-2xl">More in {day.city}</h2>
          <button onClick={onClose} aria-label="Close" className="p-2 rounded-lg hover:bg-paper-deep cursor-pointer"><X /></button>
        </div>
        <p className="text-ink-soft mt-1 mb-4">Places that didn't make Day {dayIndex + 1}, and why. Add one and we'll rearrange the day around it.</p>
        {ideas.length === 0 && <p className="text-ink-soft">You've got everything we know about here.</p>}
        <ul className="space-y-3">
          {ideas.map(({ place, reason }) => (
            <li key={place.id} className="sticker p-3">
              <div className="flex justify-between gap-3">
                <div>
                  <p className="font-bold">{place.name}</p>
                  <p className="text-sm text-ink-soft">{place.blurb}</p>
                  <p className="text-xs text-ink-faint mt-1">{reason} {duration(place.duration)}.</p>
                </div>
                <Button size="sm" variant="soft" onClick={() => onAdd(place.id)} aria-label={`Add ${place.name} to day ${dayIndex + 1}`}><Plus size={16} />Add</Button>
              </div>
            </li>
          ))}
        </ul>
      </motion.aside>
    </motion.div>
  )
}

export default function TripPage() {
  const { id } = useParams()
  const { current, history, pending, load, push, optimistic, undo, setPending } = useTrip()
  const [dayIdx, setDayIdx] = useState(0)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [notFound, setNotFound] = useState<string | null>(null)
  const [restaurants, setRestaurants] = useState<Record<string, Restaurant[]>>({})
  const [copied, setCopied] = useState(false)
  const [storyOpen, setStoryOpen] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [posterOpen, setPosterOpen] = useState(false)

  useEffect(() => {
    if (!id || current?.plan.id === id) return
    api.getTrip(id).then((t) => load({ request: t.request, plan: t.plan })).catch((e) => setNotFound(e.message))
  }, [id, current?.plan.id, load])

  const plan = current?.plan
  const day = plan?.days[Math.min(dayIdx, (plan?.days.length ?? 1) - 1)]

  useEffect(() => {
    if (!day || restaurants[day.city_id]) return
    api.cityPlaces(day.city_id).then((r) => setRestaurants((m) => ({ ...m, [day.city_id]: (r as unknown as { restaurants: Restaurant[] }).restaurants }))).catch(() => {})
  }, [day, restaurants])

  /** Apply an edit: optimistic UI first, then the optimizer's answer replaces it. */
  const edit = useCallback(async (mutate: (req: TripRequest) => void, optimisticPlan?: (p: Plan) => void, msg?: string) => {
    if (!current) return
    const req = clone(current.request)
    mutate(req)
    if (optimisticPlan) { const p = clone(current.plan); optimisticPlan(p); optimistic(p) }
    setPending(true)
    try {
      const next = await api.updateTrip(current.plan.id, req)
      push({ request: req, plan: next })
      if (msg) setToast(msg)
    } catch (e) {
      optimistic(current.plan)
      setToast((e as Error).message)
    } finally {
      setPending(false)
    }
  }, [current, optimistic, push, setPending])

  const lockedIds = useMemo(() => new Set(Object.values(current?.request.overrides.pinned ?? {}).flat()), [current])

  if (notFound) return (
    <main className="max-w-xl mx-auto px-5 py-20 text-center">
      <Mountains size={96} className="mx-auto" />
      <h1 className="font-display text-3xl mt-4">We couldn't find that trip</h1>
      <p className="text-ink-soft mt-2">{notFound}</p>
      <Link to="/plan"><Button className="mt-6">Plan a new trip</Button></Link>
    </main>
  )
  if (!plan || !day || !current) return (
    <main className="max-w-6xl mx-auto px-5 py-10 animate-pulse" aria-busy="true">
      <div className="h-12 w-2/3 bg-paper-deep rounded-xl" /><div className="mt-6 grid lg:grid-cols-2 gap-6"><div className="h-96 bg-paper-deep rounded-2xl" /><div className="h-96 bg-paper-deep rounded-2xl" /></div>
    </main>
  )

  const d = day.day
  const actions: TimelineActions = {
    remove: (pid) => edit((r) => { scrub(r.overrides, pid); r.overrides.excluded.push(pid) },
      (p) => { p.days[d].items = p.days[d].items.filter((i) => !(i.type === 'place' && i.place.id === pid)) }, 'Removed. Undo if you change your mind.'),
    toggleLock: (pid, lock) => edit((r) => {
      scrub(r.overrides, pid)
      if (lock) (r.overrides.pinned[d] ??= []).push(pid)
    }, undefined, lock ? 'Locked to this day.' : 'Unlocked.'),
    moveToDay: (pid, to) => edit((r) => {
      scrub(r.overrides, pid)
      ;(r.overrides.pinned[to] ??= []).push(pid)
      delete r.overrides.day_orders[d]
      delete r.overrides.day_orders[to]
    }, (p) => { p.days[d].items = p.days[d].items.filter((i) => !(i.type === 'place' && i.place.id === pid)) }, `Moved to Day ${to + 1}.`),
    reorder: (ids) => edit((r) => {
      for (const pid of ids) scrub(r.overrides, pid)
      r.overrides.day_orders[d] = ids
    }, (p) => {
      const places = new Map(p.days[d].items.filter((i) => i.type === 'place').map((i) => [i.type === 'place' ? i.place.id : '', i]))
      p.days[d].items = ids.map((x) => places.get(x)!).filter(Boolean)
    }, 'Your order is kept. Times updated.'),
    toggleMeal: (meal, on) => edit((r) => {
      const cur = r.overrides.meals_by_day[d] ?? [...day.meals]
      r.overrides.meals_by_day[d] = on ? [...new Set([...cur, meal])] : cur.filter((m) => m !== meal)
    }, (p) => { if (!on) p.days[d].items = p.days[d].items.filter((i) => !(i.type === 'meal' && i.meal === meal)) }),
    swapRestaurant: (meal, rid) => edit((r) => { r.overrides.swap_restaurants[`${d}:${meal}`] = rid }, undefined, 'Swapped.'),
    swapPlace: (oldId, newId) => edit((r) => {
      scrub(r.overrides, oldId); scrub(r.overrides, newId)
      r.overrides.excluded.push(oldId)
      ;(r.overrides.pinned[d] ??= []).push(newId)
      delete r.overrides.day_orders[d]
    }, undefined, 'Swapped, and the rest of the day was re-optimised.'),
  }

  /** Live replanning: stops that finished before "now" count as done; the rest is re-solved. */
  const replan = (st: { now: string; late?: number; tired?: boolean; rain?: boolean }, msg: string) => edit((r) => {
    const nowMin = toMin(st.now)
    const done = day.items.flatMap((i) => i.type === 'place' && i.start_min + i.place.duration <= nowMin
      ? [{ id: i.place.id, start: i.start_min, end: i.start_min + i.place.duration }] : [])
    r.overrides.live = { ...(r.overrides.live ?? {}), [d]: { ...st, done } }
    delete r.overrides.day_orders[d]
  }, undefined, msg)

  const doUndo = async () => {
    const prev = undo()
    if (prev) {
      setToast('Undone.')
      api.updateTrip(prev.plan.id, prev.request).catch(() => {})
    }
  }

  const share = async () => {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    catch { setToast('Copy this page link to share it.') }
  }

  const wx = WEATHER[day.weather.condition] ?? WEATHER.clear
  const statusNote = plan.status !== 'ok' ? plan.budget.notes : []

  return (
    <main className="max-w-6xl mx-auto px-5 pt-6 pb-10">
      {/* trip header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Note>{plan.dates.flexible ? 'sample dates, your month' : 'your trip'}</Note>
          <h1 className="font-display text-3xl sm:text-5xl leading-tight">{plan.title}</h1>
          <p className="mt-2 text-ink-soft">
            {prettyDate(plan.dates.start)} to {prettyDate(plan.dates.end)}, {plan.group_size} {plan.group_size === 1 ? 'traveller' : 'travellers'}
            {plan.origin ? `, from ${plan.origin.name}` : ''}
          </p>
          <ul className="mt-2 text-sm text-ink-soft space-y-0.5">{plan.summary.map((s) => <li key={s}>{s}</li>)}</ul>
        </div>
        <div className="flex gap-2">
          <Button variant="soft" size="sm" onClick={doUndo} disabled={!history.length || pending}><RotateCcw size={15} />Undo</Button>
          <Button variant="soft" size="sm" onClick={share}>{copied ? <Check size={15} /> : <Link2 size={15} />}{copied ? 'Copied' : 'Share'}</Button>
          <Button variant="soft" size="sm" onClick={() => setStoryOpen(true)}><BookOpen size={15} />Story mode</Button>
        </div>
      </div>

      {statusNote.length > 0 && (
        <div className="mt-5 rounded-2xl border-2 border-rose bg-rose-soft/70 px-4 py-3" role="alert">
          <p className="font-bold">{plan.status === 'budget_too_low' ? 'This budget is tight for this trip' : 'This plan runs over your budget'}</p>
          <ul className="mt-1 text-sm list-disc pl-5 space-y-0.5">{statusNote.map((n) => <li key={n}>{n}</li>)}</ul>
        </div>
      )}

      <div className="mt-6"><TripOverview plan={plan} onPoster={() => setPosterOpen(true)} /></div>

      {/* day tabs */}
      <div className="mt-7 -mx-5 px-5 overflow-x-auto" role="tablist" aria-label="Days">
        <div className="flex gap-2 pb-2 min-w-max">
          {plan.days.map((dd, i) => (
            <button key={dd.day} role="tab" aria-selected={i === dayIdx} onClick={() => setDayIdx(i)}
              className={clsx('rounded-xl border-2 px-3.5 py-2 text-left transition-all cursor-pointer',
                i === dayIdx ? 'border-ink bg-card shadow-[3px_4px_0_#22306b] -translate-y-0.5' : 'border-ink/20 bg-card/60 hover:border-ink/60')}>
              <span className="flex items-center gap-2 font-bold">
                <span className="w-3 h-3 rounded-full border border-ink" style={{ background: dayColor(dd.day) }} />Day {dd.day + 1}
                <span aria-hidden="true">{(WEATHER[dd.weather.condition] ?? WEATHER.clear).emoji}</span>
              </span>
              <span className="block text-xs text-ink-soft">{prettyDate(dd.date)}, {dd.city}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5 grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-6 items-start">
        {/* timeline column */}
        <section aria-labelledby="day-h" className={clsx('transition-opacity', pending && 'opacity-70')}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="day-h" className="font-display text-2xl">{day.weekday} in {day.city}</h2>
              <p className="text-sm text-ink-soft">
                {wx.emoji} {wx.label}, around {Math.round(day.weather.tmax)}°C. Sunrise {day.sunrise}, sunset {day.sunset}.
              </p>
            </div>
            <Button size="sm" variant="soft" onClick={() => setAdding(true)}><Plus size={16} />Add a stop</Button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2" aria-label="Meals planned today">
            {MEALS.map((m) => {
              const on = day.meals.includes(m.key)
              return <Chip key={m.key} selected={on} onClick={() => actions.toggleMeal(m.key, !on)} className="!py-1 !px-3 text-xs">{m.label}</Chip>
            })}
          </div>

          <details className="mt-3 text-sm">
            <summary className="cursor-pointer font-semibold text-teal">Why this day looks like this</summary>
            <ul className="mt-2 space-y-1">{day.why.map((w) => <li key={w}>✏️ {w}</li>)}</ul>
          </details>

          {day.unplaced?.length > 0 && (
            <div className="mt-3 rounded-xl border-2 border-rose bg-rose-soft/60 px-3 py-2 text-sm" role="alert">
              {day.unplaced.map((u) => <p key={u.id}><b>{u.name}</b> couldn't fit today. {u.reason}</p>)}
            </div>
          )}

          <div className="mt-4">
            <Timeline day={day} dayCount={plan.days.length} lockedIds={lockedIds}
              restaurants={restaurants[day.city_id] ?? null} actions={actions} activeId={activeId}
              onHover={setActiveId} />
          </div>

          <div className="mt-5 space-y-3">
            <SurpriseCard day={day} onAdd={(pid) => edit((r) => { scrub(r.overrides, pid); (r.overrides.pinned[d] ??= []).push(pid) }, undefined, 'Surprise added!')} />
            <PlanB day={day} onUse={() => replan({ now: day.start, rain: true }, 'Switched today to the indoor Plan B.')} />
            <LivePanel day={day} busy={pending} onReplan={(st) => replan(st, st.rain ? 'Rest of today is now indoors.' : st.tired ? 'Taking it easy: the rest of today is lighter.' : 'Pushed back and re-planned the rest of today.')} />
          </div>

          {day.maps_route_urls.length > 0 && (
            <div className="mt-5 flex flex-wrap gap-2">
              {day.maps_route_urls.map((u, i) => (
                <a key={u} href={u} target="_blank" rel="noreferrer">
                  <Button size="sm"><Navigation size={15} />Navigate today's route{day.maps_route_urls.length > 1 ? ` (part ${i + 1})` : ''}</Button>
                </a>
              ))}
            </div>
          )}
        </section>

        {/* map + budget column */}
        <aside className="space-y-6 lg:sticky lg:top-4 order-first lg:order-none">
          <div className="h-[280px] sm:h-[420px]">
            <Suspense fallback={<div className="h-full rounded-2xl bg-paper-deep animate-pulse" />}>
              <DayMap day={day} activeId={activeId} onPick={(pid) => {
                setActiveId(pid)
                document.getElementById(`item-${pid}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }} onPlayStop={setActiveId} />
            </Suspense>
          </div>
          <div className="hidden lg:block space-y-6"><BudgetPanel plan={plan} /><WhatsOn plan={plan} /></div>
        </aside>
        <div className="lg:hidden space-y-6"><BudgetPanel plan={plan} /><WhatsOn plan={plan} /></div>
      </div>

      <RouteDivider className="mt-14 block" />
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-ink-soft">Happy with it? Bookmark this page or share the link with your group.</p>
        <Link to="/plan"><Button variant="soft">Plan another trip</Button></Link>
      </div>

      <AnimatePresence>
        {adding && <AddStop plan={plan} dayIndex={dayIdx} onClose={() => setAdding(false)}
          onAdd={(pid) => { setAdding(false); edit((r) => { scrub(r.overrides, pid); (r.overrides.pinned[d] ??= []).push(pid) }, undefined, `Added to Day ${d + 1}.`) }} />}
      </AnimatePresence>
      <AnimatePresence>{toast && <Toast msg={toast} onClose={() => setToast(null)} />}</AnimatePresence>
      <AnimatePresence>{posterOpen && <PosterModal plan={plan} onClose={() => setPosterOpen(false)} />}</AnimatePresence>
      <AnimatePresence>{storyOpen && <StoryModal plan={plan} onClose={() => setStoryOpen(false)} />}</AnimatePresence>
      {!chatOpen && <ChatButton onClick={() => setChatOpen(true)} />}
      <AnimatePresence>
        {chatOpen && <ChatDrawer plan={plan} onClose={() => setChatOpen(false)}
          onPlan={(p, r) => { push({ request: r as TripRequest, plan: p }); setToast('Plan updated by the assistant. Undo if you prefer the old one.') }} />}
      </AnimatePresence>
      {pending && <div className="fixed top-0 inset-x-0 h-1 bg-marigold animate-pulse z-50" aria-label="Updating plan" />}
    </main>
  )
}

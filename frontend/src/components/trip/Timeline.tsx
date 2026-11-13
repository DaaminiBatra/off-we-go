import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { ExternalLink, GripVertical, Lock, LockOpen, MoreHorizontal, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { THEME_ICON } from '../doodles'
import { dayColor, duration, MODE_EMOJI, MODE_LABEL, money } from '../../lib/format'
import { wikiPhoto, type Photo } from '../../lib/photos'
import type { Day, DayItem, Leg, Meal, Restaurant } from '../../lib/types'

type PlaceItem = Extract<DayItem, { type: 'place' }>
type MealItem = Extract<DayItem, { type: 'meal' }>

export interface TimelineActions {
  remove: (placeId: string) => void
  toggleLock: (placeId: string, locked: boolean) => void
  moveToDay: (placeId: string, toDay: number) => void
  reorder: (ids: string[]) => void
  toggleMeal: (meal: Meal, on: boolean) => void
  swapRestaurant: (meal: Meal, restaurantId: string) => void
  swapPlace: (oldId: string, newId: string) => void
}

function Thumb({ wiki, category }: { wiki: string | null; category: string }) {
  const [photo, setPhoto] = useState<Photo | null>(null)
  useEffect(() => { let ok = true; wikiPhoto(wiki).then((p) => ok && setPhoto(p)); return () => { ok = false } }, [wiki])
  const themeKey = { history: 'history', landmark: 'history', museum: 'art', art: 'art', nature: 'nature', viewpoint: 'photography', spiritual: 'wellness', market: 'markets', food: 'food', adventure: 'adventure', nightlife: 'nightlife', quirky: 'quirky' }[category] ?? 'hidden_gems'
  const Icon = THEME_ICON[themeKey]
  if (photo) {
    return (
      <a href={photo.href} target="_blank" rel="noreferrer" className="block shrink-0 w-20 h-20 sm:w-24 sm:h-24 rounded-xl overflow-hidden border-2 border-ink/80 relative group" title={`Photo: ${photo.credit}`}>
        <img src={photo.src} alt="" className="w-full h-full object-cover" loading="lazy" />
        <span className="absolute bottom-0 inset-x-0 text-[9px] bg-ink/70 text-white px-1 opacity-0 group-hover:opacity-100">Wikimedia</span>
      </a>
    )
  }
  return <div className="shrink-0 w-20 h-20 sm:w-24 sm:h-24 rounded-xl bg-paper-deep border-2 border-ink/20 grid place-items-center"><Icon size={52} /></div>
}

function PlaceCard({ it, n, day, dayCount, locked, actions, active, onHover }: {
  it: PlaceItem; n: number; day: Day; dayCount: number; locked: boolean; actions: TimelineActions; active: boolean; onHover: (id: string | null) => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: it.place.id })
  const [why, setWhy] = useState(false)
  const [menu, setMenu] = useState(false)
  const p = it.place
  return (
    <motion.li
      ref={setNodeRef}
      layout
      initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0, marginTop: 0 }}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      id={`item-${p.id}`}
      onMouseEnter={() => onHover(p.id)} onMouseLeave={() => onHover(null)}
      className={clsx('relative sticker p-3 sm:p-4 bg-card', isDragging && 'z-10 shadow-[var(--shadow-lift)] rotate-1', active && 'ring-4 ring-marigold/60', it.done && 'opacity-60')}
    >
      <div className="flex gap-3">
        <button {...attributes} {...listeners} aria-label={`Drag to reorder ${p.name}`}
          className="self-center -ml-1 p-1 text-ink-faint hover:text-ink cursor-grab active:cursor-grabbing touch-none">
          <GripVertical size={18} />
        </button>
        <Thumb wiki={p.wiki} category={p.category} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-bold text-ink-soft tabular-nums">
                <span className="inline-grid place-items-center w-5 h-5 rounded-full border-2 border-ink text-[11px] mr-1.5 align-[-3px]" style={{ background: dayColor(day.day) }}>{n}</span>
                {it.start} to {it.end}
              </p>
              <h3 className="font-bold text-lg leading-snug">{p.name}</h3>
            </div>
            <div className="relative shrink-0">
              <button onClick={() => setMenu((m) => !m)} aria-label={`More actions for ${p.name}`} aria-expanded={menu}
                className="p-1.5 rounded-lg hover:bg-paper-deep cursor-pointer"><MoreHorizontal size={18} /></button>
              <AnimatePresence>
                {menu && (
                  <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
                    className="absolute right-0 top-9 z-20 w-56 sticker p-1.5 text-sm" onMouseLeave={() => setMenu(false)}>
                    <button className="w-full text-left px-3 py-2 rounded-lg hover:bg-paper-deep flex items-center gap-2 cursor-pointer"
                      onClick={() => { setMenu(false); actions.toggleLock(p.id, !locked) }}>
                      {locked ? <LockOpen size={15} /> : <Lock size={15} />}{locked ? 'Unlock (let us move it)' : 'Lock to this day'}
                    </button>
                    {(it.alternatives?.length ?? 0) > 0 && (
                      <div className="px-3 py-2">
                        <label className="text-ink-soft text-xs block mb-1" htmlFor={`sw-${p.id}`}>Swap for something similar</label>
                        <select id={`sw-${p.id}`} defaultValue="" className="w-full rounded-lg border-2 border-ink/20 bg-card px-2 py-1"
                          onChange={(e) => { if (e.target.value) { setMenu(false); actions.swapPlace(p.id, e.target.value) } }}>
                          <option value="" disabled>Pick an alternative</option>
                          {it.alternatives!.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                        </select>
                      </div>
                    )}
                    {dayCount > 1 && (
                      <div className="px-3 py-2">
                        <label className="text-ink-soft text-xs block mb-1" htmlFor={`mv-${p.id}`}>Move to</label>
                        <select id={`mv-${p.id}`} defaultValue="" className="w-full rounded-lg border-2 border-ink/20 bg-card px-2 py-1"
                          onChange={(e) => { if (e.target.value !== '') { setMenu(false); actions.moveToDay(p.id, +e.target.value) } }}>
                          <option value="" disabled>Pick a day</option>
                          {Array.from({ length: dayCount }, (_, i) => i).filter((i) => i !== day.day).map((i) => <option key={i} value={i}>Day {i + 1}</option>)}
                        </select>
                      </div>
                    )}
                    <button className="w-full text-left px-3 py-2 rounded-lg hover:bg-rose-soft flex items-center gap-2 text-ink cursor-pointer"
                      onClick={() => { setMenu(false); actions.remove(p.id) }}><Trash2 size={15} />Remove from trip</button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
          {p.blurb && <p className="text-sm text-ink-soft mt-0.5">{p.blurb}</p>}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-sm">
            <span>{p.cost ? money(p.cost, p.currency) : 'Free'}</span>
            <span className="text-ink-faint">{duration(p.duration)}</span>
            {it.done && <span className="font-semibold text-teal">Done ✓</span>}
            {locked && <span className="inline-flex items-center gap-1 text-teal font-semibold"><Lock size={13} />Locked</span>}
            {!p.hours_verified && <span className="text-ink-faint">Hours unverified</span>}
            <a href={p.maps_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold underline decoration-marigold decoration-2 underline-offset-4">
              Open in Google Maps<ExternalLink size={13} />
            </a>
            <button onClick={() => setWhy((w) => !w)} aria-expanded={why} className="font-semibold text-teal hover:underline cursor-pointer">
              {why ? 'Hide why' : 'Why this?'}
            </button>
          </div>
          {it.warnings.map((w) => <p key={w} className="mt-2 text-sm font-semibold text-rose">{w}</p>)}
          <AnimatePresence>
            {why && (
              <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden mt-2 space-y-1 text-sm">
                {it.why.map((w) => <li key={w} className="flex gap-2"><span aria-hidden="true">✏️</span><span>{w}</span></li>)}
              </motion.ul>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.li>
  )
}

function MealCard({ it, restaurants, actions, active, onHover }: {
  it: MealItem; restaurants: Restaurant[] | null; actions: TimelineActions; active: boolean; onHover: (id: string | null) => void
}) {
  const r = it.restaurant
  const id = `${it.meal}-${r.id}`
  const options = (restaurants ?? []).filter((x) => x.id !== r.id)
  return (
    <motion.li layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, height: 0 }}
      id={`item-${id}`} onMouseEnter={() => onHover(id)} onMouseLeave={() => onHover(null)}
      className={clsx('rounded-2xl border-2 border-dashed border-ink/30 bg-paper-deep/60 px-4 py-3', active && 'ring-4 ring-marigold/60')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-ink-soft tabular-nums">{it.start} {it.label}</p>
        <button onClick={() => actions.toggleMeal(it.meal, false)} className="text-xs font-semibold text-ink-soft hover:text-ink underline underline-offset-2 cursor-pointer">
          Skip {it.label.toLowerCase()} today
        </button>
      </div>
      <p className="font-bold">{it.meal === 'cafe' ? '☕' : '🍽️'} {r.name}</p>
      <p className="text-sm text-ink-soft">
        {r.cuisine}{r.veg === 'pure_veg' ? ', pure veg' : r.veg === 'veg_friendly' ? ', veg-friendly' : ''}. About {money(r.cost, r.currency)} each{r.cost_estimated ? ' (estimate)' : ''}.
      </p>
      <div className="flex flex-wrap items-center gap-3 mt-1.5 text-sm">
        <a href={r.maps_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold underline decoration-marigold decoration-2 underline-offset-4">
          {r.generic ? 'Find restaurants nearby' : 'Open in Google Maps'}<ExternalLink size={13} />
        </a>
        {options.length > 0 && (
          <label className="inline-flex items-center gap-1.5">
            <span className="text-ink-soft">Swap:</span>
            <select defaultValue="" onChange={(e) => e.target.value && actions.swapRestaurant(it.meal, e.target.value)}
              className="rounded-lg border-2 border-ink/20 bg-card px-2 py-0.5 max-w-[11rem]">
              <option value="" disabled>another place</option>
              {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {it.warnings.map((w) => <p key={w} className="mt-1 text-sm font-semibold text-rose">{w}</p>)}
    </motion.li>
  )
}

function TravelLeg({ it }: { it: Extract<DayItem, { type: 'travel' }> }) {
  return (
    <li className="flex items-center gap-3 pl-6 text-sm text-ink-soft" aria-label={`${MODE_LABEL[it.mode] ?? it.mode}, ${duration(it.minutes)}`}>
      <span className="h-7 border-l-2 border-dashed border-ink/35 ml-[3px]" aria-hidden="true" />
      <span>{MODE_EMOJI[it.mode] ?? '➜'} {MODE_LABEL[it.mode] ?? it.mode} {duration(it.minutes)}</span>
      {it.km > 0 && <span className="text-ink-faint">{it.km} km</span>}
      {it.estimate && <span className="text-[11px] rounded bg-paper-deep px-1.5 py-0.5">estimate</span>}
    </li>
  )
}

export function LegCard({ leg, kind }: { leg: Leg; kind: 'arrive' | 'depart' }) {
  return (
    <div className="sticker p-4 bg-teal-soft/60 flex items-center gap-3">
      <span className="text-3xl" aria-hidden="true">{leg.icon}</span>
      <div>
        <p className="font-bold">{kind === 'arrive' ? `${leg.from} to ${leg.to}` : `Head home: ${leg.from} to ${leg.to}`}</p>
        <p className="text-sm text-ink-soft">
          {MODE_LABEL[leg.mode]}, about {duration(leg.minutes)}{leg.km ? `, ${leg.km.toLocaleString()} km` : ''}.
          {kind === 'arrive' && leg.arrive_local ? ` Leave ${leg.depart_local}, arrive around ${leg.arrive_local} local time.` : ''}
          {' '}Estimated from distance.
        </p>
      </div>
    </div>
  )
}

export default function Timeline({ day, dayCount, lockedIds, restaurants, actions, activeId, onHover }: {
  day: Day; dayCount: number; lockedIds: Set<string>; restaurants: Restaurant[] | null
  actions: TimelineActions; activeId: string | null; onHover: (id: string | null) => void
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const placeIds = day.items.filter((i): i is PlaceItem => i.type === 'place').map((i) => i.place.id)
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return
    const from = placeIds.indexOf(String(e.active.id))
    const to = placeIds.indexOf(String(e.over.id))
    actions.reorder(arrayMove(placeIds, from, to))
  }
  let n = 0
  const mealOptions = (meal: Meal) => (restaurants ?? []).filter((r) => (r as Restaurant & { meals?: string[] }).meals?.includes(meal) ?? true)

  return (
    <div className="space-y-3">
      {day.arrival && <LegCard leg={day.arrival} kind="arrive" />}
      {placeIds.length === 0 && day.items.length === 0 && (
        <div className="sticker p-6 text-center">
          <p className="font-display text-xl">A free day</p>
          <p className="text-ink-soft mt-1">Nothing fits here yet. Add a stop from the ideas list, or keep it as a rest day.</p>
        </div>
      )}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={placeIds} strategy={verticalListSortingStrategy}>
          <ol className="space-y-2.5">
            <AnimatePresence initial={false}>
              {day.items.map((it, i) => {
                if (it.type === 'travel') return <TravelLeg key={`t-${i}`} it={it} />
                if (it.type === 'meal') return <MealCard key={`m-${it.meal}`} it={it} restaurants={mealOptions(it.meal)} actions={actions} active={activeId === `${it.meal}-${it.restaurant.id}`} onHover={onHover} />
                n += 1
                return <PlaceCard key={it.place.id} it={it} n={n} day={day} dayCount={dayCount} locked={lockedIds.has(it.place.id)} actions={actions} active={activeId === it.place.id} onHover={onHover} />
              })}
            </AnimatePresence>
          </ol>
        </SortableContext>
      </DndContext>
      {day.missed_meals.length > 0 && (
        <p className="text-sm text-ink-soft">No {day.missed_meals.join(' or ')} slot fits today's timings{day.departure ? ' before you head home' : ''}.</p>
      )}
      {day.departure && <LegCard leg={day.departure} kind="depart" />}
    </div>
  )
}

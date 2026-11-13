import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Chai, Compass, Suitcase, THEME_ICON } from '../components/doodles'
import { Button, Chip, Choice, Hearts, Note } from '../components/ui'
import { api, ApiError } from '../lib/api'
import { useDraft, useTrip } from '../lib/store'
import type { Meal, Meta, TripRequest } from '../lib/types'

const STEPS = ['Where', 'When & who', 'Your vibe', 'Travel style']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function Progress({ step, onJump }: { step: number; onJump: (i: number) => void }) {
  return (
    <nav aria-label="Planning steps" className="relative">
      <div className="absolute left-4 right-4 top-[15px] h-[2px] dashed-route opacity-40" aria-hidden="true" />
      <ol className="relative flex justify-between">
        {STEPS.map((s, i) => (
          <li key={s} className="flex flex-col items-center gap-1.5 w-20">
            <button
              type="button"
              onClick={() => i < step && onJump(i)}
              disabled={i > step}
              aria-current={i === step ? 'step' : undefined}
              className={clsx('w-8 h-8 rounded-full border-2 border-ink grid place-items-center font-bold text-sm transition-colors',
                i < step && 'bg-teal text-white cursor-pointer', i === step && 'bg-marigold', i > step && 'bg-card text-ink-faint border-ink/30')}
            >
              {i < step ? '✓' : i + 1}
            </button>
            <span className={clsx('text-xs sm:text-sm text-center font-semibold', i === step ? 'text-ink' : 'text-ink-faint')}>{s}</span>
          </li>
        ))}
      </ol>
    </nav>
  )
}

/* ------------------------------------------------------------ step 1: where */
function WhereStep({ meta, d, set }: { meta: Meta; d: TripRequest; set: (p: Partial<TripRequest>) => void }) {
  const country = meta.countries.find((c) => c.code === d.country) ?? meta.countries[0]
  const [suggesting, setSuggesting] = useState(false)
  const [suggestNote, setSuggestNote] = useState<string | null>(null)
  const cityName = (id: string) => meta.countries.flatMap((c) => c.regions.flatMap((r) => r.cities)).find((c) => c.id === id)?.name ?? id

  const toggle = (id: string) => set({ cities: d.cities.includes(id) ? d.cities.filter((c) => c !== id) : [...d.cities, id] })

  const suggest = async () => {
    setSuggesting(true)
    setSuggestNote(null)
    try {
      const themes = Object.keys(d.themes).length ? d.themes : { history: 3, nature: 3, food: 3 }
      const r = await api.suggestRoute({ country: d.country, days: d.days, themes, origin: d.origin })
      set({ cities: r.cities.map((c) => c.id) })
      setSuggestNote(r.cities.map((c) => `${c.name}: ${c.why.toLowerCase()}`).join('. ') + '.')
    } catch (e) {
      setSuggestNote((e as Error).message)
    } finally {
      setSuggesting(false)
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-bold text-lg mb-3">Which country?</h2>
        <div className="flex flex-wrap gap-2">
          {meta.countries.map((c) => (
            <Chip key={c.code} selected={c.code === d.country}
              onClick={() => set({ country: c.code, cities: c.code === d.country ? d.cities : [] })}>
              <span className="mr-1">{c.flag}</span>{c.name}
            </Chip>
          ))}
        </div>
      </div>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h2 className="font-bold text-lg">Which cities? <span className="font-normal text-ink-soft text-base">Pick in the order you'll visit.</span></h2>
          <Button variant="soft" size="sm" onClick={suggest} disabled={suggesting}>
            {suggesting ? 'Thinking…' : '✨ Help me pick cities'}
          </Button>
        </div>
        {suggestNote && <p className="mb-3 text-sm bg-teal-soft/60 rounded-xl px-3 py-2">{suggestNote}</p>}
        <div className="grid sm:grid-cols-2 gap-4">
          {country.regions.map((r) => (
            <div key={r.name} className="rounded-2xl border-2 border-ink/15 bg-card/70 p-4">
              <h3 className="font-semibold text-ink-soft text-sm mb-2">{r.name}</h3>
              <div className="flex flex-wrap gap-2">
                {r.cities.map((c) => {
                  const idx = d.cities.indexOf(c.id)
                  return (
                    <Chip key={c.id} selected={idx >= 0} onClick={() => c.available && toggle(c.id)}
                      className={!c.available ? 'opacity-45 cursor-not-allowed' : ''}
                      title={!c.available ? 'Needs live mode (API keys) - demo covers Rishikesh, Mussoorie, Jaipur and Bangkok' : undefined}>
                      {idx >= 0 && <span className="mr-1.5 inline-grid place-items-center w-5 h-5 rounded-full bg-marigold text-ink text-xs">{idx + 1}</span>}
                      {c.name}
                    </Chip>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
        {!meta.live && <p className="text-sm text-ink-faint mt-3">Demo mode: Rishikesh, Mussoorie, Jaipur and Bangkok have full data. Other cities switch on once the live data keys are added.</p>}
        {d.cities.length > 1 && (
          <p className="mt-3 font-hand text-2xl">Route: {d.cities.map(cityName).join(' → ')}</p>
        )}
      </div>

      <div className="max-w-xs">
        <label htmlFor="origin" className="font-bold text-lg block mb-2">Starting from</label>
        <select id="origin" value={d.origin ?? ''} onChange={(e) => set({ origin: e.target.value || null })}
          className="w-full rounded-xl border-2 border-ink/25 bg-card px-3 py-2.5 font-semibold">
          {meta.origins.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          <option value="">I'm already there</option>
        </select>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------ step 2: when & who */
function WhenStep({ meta, d, set }: { meta: Meta; d: TripRequest; set: (p: Partial<TripRequest>) => void }) {
  const exact = d.start_date !== null
  const today = new Date().toISOString().slice(0, 10)
  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-bold text-lg mb-3">When?</h2>
        <div className="flex gap-2 mb-4">
          <Chip selected={exact} onClick={() => set({ start_date: d.start_date ?? today, season_month: null })}>I know my dates</Chip>
          <Chip selected={!exact} onClick={() => set({ start_date: null, season_month: d.season_month ?? ((new Date().getMonth() + 1) % 12) + 1 })}>Just a month</Chip>
        </div>
        {exact ? (
          <label className="block max-w-xs">
            <span className="text-sm text-ink-soft">Start date</span>
            <input type="date" min={today} value={d.start_date ?? ''} onChange={(e) => set({ start_date: e.target.value || today })}
              className="mt-1 w-full rounded-xl border-2 border-ink/25 bg-card px-3 py-2.5 font-semibold" />
          </label>
        ) : (
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Month">
            {MONTHS.map((m, i) => <Chip key={m} selected={d.season_month === i + 1} onClick={() => set({ season_month: i + 1 })}>{m}</Chip>)}
          </div>
        )}
      </div>

      <div className="flex items-center gap-4">
        <span className="font-bold text-lg">How many days?</span>
        <div className="flex items-center rounded-xl border-2 border-ink bg-card overflow-hidden">
          <button type="button" aria-label="Fewer days" className="px-4 py-2 text-xl font-bold hover:bg-paper-deep cursor-pointer" onClick={() => set({ days: Math.max(1, d.days - 1) })}>−</button>
          <span className="px-3 font-display text-2xl min-w-12 text-center" aria-live="polite">{d.days}</span>
          <button type="button" aria-label="More days" className="px-4 py-2 text-xl font-bold hover:bg-paper-deep cursor-pointer" onClick={() => set({ days: Math.min(21, d.days + 1) })}>+</button>
        </div>
      </div>
      {d.days < d.cities.length && <p className="text-rose font-semibold -mt-5">You picked {d.cities.length} cities - give it at least {d.cities.length} days.</p>}

      <Choice label="Who's going?" value={d.travellers} onChange={(v) => set({ travellers: v })} options={[
        { value: 'solo', label: 'Just me' }, { value: 'couple', label: 'Couple' }, { value: 'friends', label: 'Friends' },
        { value: 'family_kids', label: 'Family + kids' }, { value: 'family_elders', label: 'Family + elders' },
      ]} />

      <div>
        <h2 className="font-bold text-lg mb-1">Budget per person, all-in</h2>
        <p className="text-sm text-ink-soft mb-3">Travel, stay, food, tickets and local rides. We'll split it across the days for you.</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="text-sm text-ink-soft">Currency</span>
            <select value={d.currency} onChange={(e) => set({ currency: e.target.value })}
              className="mt-1 block rounded-xl border-2 border-ink/25 bg-card px-3 py-2.5 font-semibold">
              {meta.currencies.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-sm text-ink-soft">From</span>
            <input type="number" inputMode="numeric" min={0} value={d.budget_min} onChange={(e) => set({ budget_min: Math.max(0, +e.target.value) })}
              className="mt-1 block w-32 rounded-xl border-2 border-ink/25 bg-card px-3 py-2.5 font-semibold" />
          </label>
          <label className="block">
            <span className="text-sm text-ink-soft">Up to</span>
            <input type="number" inputMode="numeric" min={1} value={d.budget_max} onChange={(e) => set({ budget_max: Math.max(1, +e.target.value) })}
              className="mt-1 block w-36 rounded-xl border-2 border-ink/25 bg-card px-3 py-2.5 font-semibold" />
          </label>
        </div>
        {d.budget_max < d.budget_min && <p className="text-rose font-semibold mt-2">"Up to" should be more than "From".</p>}
      </div>

      <Choice label="Where you'll stay" value={d.stay_tier} onChange={(v) => set({ stay_tier: v })} options={[
        { value: 'budget', label: 'Budget', hint: 'Hostels, simple guesthouses' },
        { value: 'mid', label: 'Comfortable', hint: 'Good 3-star hotels' },
        { value: 'nice', label: 'Treat ourselves', hint: 'Boutique and 4-5 star' },
      ]} />
    </div>
  )
}

/* ------------------------------------------------------------ step 3: vibe */
type VibeFields = { themes: Record<string, number>; avoid: string[]; niche: number }

/** Upload 3-5 inspiration photos; Gemini reads the vibe and pre-fills the hearts. */
function VibeFromPhotos({ onThemes }: { onThemes: (t: Record<string, number>) => void }) {
  const [state, setState] = useState<'idle' | 'reading' | 'done' | 'error'>('idle')
  const [note, setNote] = useState<string | null>(null)
  const [thumbs, setThumbs] = useState<string[]>([])
  const pick = async (files: FileList | null) => {
    if (!files?.length) return
    const list = Array.from(files).filter((f) => f.type.startsWith('image/')).slice(0, 5)
    setThumbs(list.map((f) => URL.createObjectURL(f)))
    setState('reading')
    setNote(null)
    try {
      const { downscale } = await import('../lib/images')
      const imgs = await Promise.all(list.map((f) => downscale(f)))
      const r = await api.vibe(imgs)
      if (!Object.keys(r.themes).length) throw new Error("Couldn't spot a clear vibe - try more varied photos.")
      onThemes(r.themes)
      setNote(r.summary)
      setState('done')
    } catch (e) {
      setNote((e as Error).message)
      setState('error')
    }
  }
  return (
    <div className="rounded-2xl border-2 border-dashed border-ink/30 bg-card/60 p-4 flex flex-wrap items-center gap-4">
      <label className="cursor-pointer">
        <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => pick(e.target.files)} />
        <span className="inline-flex items-center gap-2 rounded-xl border-2 border-ink bg-card px-4 py-2 font-bold shadow-[2px_3px_0_#22306b33] hover:bg-paper-deep">
          📷 {state === 'reading' ? 'Reading the vibe…' : 'Show us 3-5 photos you love'}
        </span>
      </label>
      {thumbs.length > 0 && (
        <div className="flex -space-x-3">{thumbs.map((t) => <img key={t} src={t} alt="" className="w-11 h-11 rounded-lg object-cover border-2 border-card rotate-3 first:-rotate-3" />)}</div>
      )}
      <p className={clsx('text-sm flex-1 min-w-48', state === 'error' ? 'text-rose font-semibold' : 'text-ink-soft')}>
        {note ?? 'Pinterest saves, old trip pics, anything. We set the hearts for you; tweak them after. Avoid photos of people.'}
      </p>
    </div>
  )
}
export function VibeStep({ meta, d, set }: { meta: Pick<Meta, 'themes' | 'avoid'>; d: VibeFields; set: (p: Partial<VibeFields>) => void }) {
  const setTheme = (k: string, v: number) => {
    const next = { ...d.themes }
    if (v <= 0) delete next[k]
    else next[k] = v
    set({ themes: next })
  }
  return (
    <div className="space-y-8">
      <div>
        <VibeFromPhotos onThemes={(t) => set({ themes: t })} />
        <h2 className="font-bold text-lg mt-6">What makes a trip great for you?</h2>
        <p className="text-sm text-ink-soft mb-4">Tap a card, then give it hearts. More hearts, more of it in your plan.</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {Object.entries(meta.themes).map(([k, label], i) => {
            const Icon = THEME_ICON[k]
            const v = d.themes[k] ?? 0
            return (
              <motion.div key={k} layout
                onClick={() => setTheme(k, v ? 0 : 3)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setTheme(k, v ? 0 : 3) } }}
                role="button" tabIndex={0} aria-pressed={v > 0}
                className={clsx('relative rounded-2xl border-2 p-3 pt-2 cursor-pointer transition-all select-none',
                  v ? 'border-ink bg-card shadow-[3px_4px_0_#22306b]' : 'border-ink/15 bg-card/60 hover:border-ink/50',
                  v ? (i % 2 ? 'rotate-1' : '-rotate-1') : '')}
              >
                <Icon size={52} />
                <p className="font-bold leading-tight mt-1">{label}</p>
                <div className={clsx('mt-1.5 transition-opacity', v ? 'opacity-100' : 'opacity-0 pointer-events-none')}>
                  <Hearts value={v} onChange={(n) => setTheme(k, n)} label={label} />
                </div>
              </motion.div>
            )
          })}
        </div>
      </div>

      <div>
        <h2 className="font-bold text-lg mb-3">Anything to skip?</h2>
        <div className="flex flex-wrap gap-2">
          {Object.entries(meta.avoid).map(([k, label]) => (
            <Chip key={k} selected={d.avoid.includes(k)}
              onClick={() => set({ avoid: d.avoid.includes(k) ? d.avoid.filter((a) => a !== k) : [...d.avoid, k] })}>{label}</Chip>
          ))}
        </div>
      </div>

      <div className="max-w-lg">
        <label htmlFor="niche" className="font-bold text-lg block mb-1">Famous sights or hidden corners?</label>
        <input id="niche" type="range" min={0} max={1} step={0.1} value={d.niche}
          onChange={(e) => set({ niche: +e.target.value })} className="w-full accent-[#1e9c8f]" />
        <div className="flex justify-between text-sm text-ink-soft"><span>The classics</span><span>Off the beaten path</span></div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------ step 4: style */
function StyleStep({ d, set }: { d: TripRequest; set: (p: Partial<TripRequest>) => void }) {
  const toggleMeal = (m: Meal) => set({ meals_default: d.meals_default.includes(m) ? d.meals_default.filter((x) => x !== m) : [...d.meals_default, m] })
  return (
    <div className="space-y-8">
      <Choice label="Pace" value={d.pace} onChange={(v) => set({ pace: v })} options={[
        { value: 'relaxed', label: 'Relaxed', hint: '2-3 things a day, long lunches' },
        { value: 'balanced', label: 'Balanced', hint: 'A full day without rushing' },
        { value: 'packed', label: 'Packed', hint: 'See as much as possible' },
      ]} />
      <Choice label="Mornings" value={d.morning_person ? 'yes' : 'no'} onChange={(v) => set({ morning_person: v === 'yes' })} options={[
        { value: 'yes', label: '🌅 Early bird', hint: 'Sunrise spots are welcome' },
        { value: 'no', label: '😴 Not a morning person', hint: 'Start after 9:30' },
      ]} />
      <Choice label="Food" value={d.food_pref} onChange={(v) => set({ food_pref: v })} options={[
        { value: 'veg', label: 'Vegetarian' }, { value: 'jain', label: 'Jain' },
        { value: 'nonveg', label: 'Non-veg' }, { value: 'local', label: 'Whatever is local' },
      ]} />
      <Choice label="Getting around" value={d.transport} onChange={(v) => set({ transport: v })} options={[
        { value: 'walking', label: '🚶 Walk', hint: 'Cabs only for long hops' }, { value: 'public', label: '🚇 Bus / metro' },
        { value: 'cab', label: '🚕 Cabs & autos' }, { value: 'car', label: '🚗 Own / rental car' },
      ]} />
      <div>
        <h2 className="font-bold text-lg mb-1">Meals to plan</h2>
        <p className="text-sm text-ink-soft mb-3">Skip any you'll sort yourselves (like breakfast from your bag). You can change this per day later.</p>
        <div className="flex flex-wrap gap-2">
          {(['breakfast', 'lunch', 'dinner', 'cafe'] as Meal[]).map((m) => (
            <Chip key={m} selected={d.meals_default.includes(m)} onClick={() => toggleMeal(m)}>
              {{ breakfast: '🍳 Breakfast', lunch: '🍛 Lunch', dinner: '🍲 Dinner', cafe: '☕ Café break' }[m]}
            </Chip>
          ))}
        </div>
      </div>
      <Choice label="Eating out" value={d.meal_tier} onChange={(v) => set({ meal_tier: v })} options={[
        { value: 'budget', label: 'Street food & dhabas' }, { value: 'mid', label: 'Good local spots' }, { value: 'nice', label: 'Special meals' },
      ]} />
    </div>
  )
}

/* ------------------------------------------------------------ making overlay */
const CHECKS = ['Finding places you\'ll love', 'Checking opening hours', 'Measuring travel times', 'Looking at the weather', 'Fitting it to your budget']

function Making() {
  const [n, setN] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setN((x) => Math.min(CHECKS.length, x + 1)), 900)
    return () => clearInterval(t)
  }, [])
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-40 bg-paper/95 grid place-items-center p-6" role="status" aria-live="polite">
      <div className="sticker p-7 max-w-sm w-full -rotate-1">
        <div className="flex gap-2 mb-3"><Compass size={46} /><Suitcase size={46} /><Chai size={46} /></div>
        <h2 className="font-display text-2xl mb-4">Doing the maths…</h2>
        <ul className="space-y-2">
          {CHECKS.map((c, i) => (
            <li key={c} className={clsx('flex items-center gap-2 transition-opacity', i <= n ? 'opacity-100' : 'opacity-30')}>
              <span className={clsx('w-5 h-5 rounded-full border-2 border-ink grid place-items-center text-xs', i < n && 'bg-teal text-white')}>{i < n ? '✓' : ''}</span>
              {c}
            </li>
          ))}
        </ul>
      </div>
    </motion.div>
  )
}

export default function PlanPage() {
  const nav = useNavigate()
  const { draft: d, setDraft, step, setStep } = useDraft()
  const load = useTrip((s) => s.load)
  const [meta, setMeta] = useState<Meta | null>(null)
  const [metaErr, setMetaErr] = useState<string | null>(null)
  const [making, setMaking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { api.meta().then(setMeta).catch((e: ApiError) => setMetaErr(e.message)) }, [])
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'smooth' }) }, [step])

  const blocker = useMemo(() => {
    if (step === 0 && d.cities.length === 0) return 'Pick at least one city.'
    if (step === 1 && d.days < d.cities.length) return `Add days: ${d.cities.length} cities need at least ${d.cities.length}.`
    if (step === 1 && d.budget_max < d.budget_min) return 'Check your budget range.'
    return null
  }, [step, d])

  const submit = async () => {
    setMaking(true)
    setError(null)
    try {
      const req = { ...d, overrides: { excluded: [], must_include: [], pinned: {}, day_orders: {}, meals_by_day: {}, swap_restaurants: {} } }
      const plan = await api.createTrip(req)
      load({ request: req, plan })
      nav(`/trip/${plan.id}`)
    } catch (e) {
      setError((e as Error).message)
      setMaking(false)
    }
  }

  if (metaErr) return <p className="max-w-xl mx-auto px-5 py-20 text-center">{metaErr}</p>
  if (!meta) return <div className="max-w-3xl mx-auto px-5 py-16 animate-pulse"><div className="h-10 bg-paper-deep rounded-xl mb-6" /><div className="h-64 bg-paper-deep rounded-2xl" /></div>

  return (
    <main className="max-w-3xl mx-auto px-5 pt-6 pb-10">
      <Progress step={step} onJump={setStep} />
      <AnimatePresence mode="wait">
        <motion.section key={step} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }}
          transition={{ duration: 0.22 }} className="mt-10">
          <h1 className="font-display text-3xl sm:text-4xl mb-1">
            {['Where are we going?', 'When, and who?', "What's the vibe?", 'How do you like to travel?'][step]}
          </h1>
          <Note className="mb-7">{['pick a country, then cities', 'dates can be loose', 'the fun part', 'last step, promise'][step]}</Note>
          {step === 0 && <WhereStep meta={meta} d={d} set={setDraft} />}
          {step === 1 && <WhenStep meta={meta} d={d} set={setDraft} />}
          {step === 2 && <VibeStep meta={meta} d={d} set={setDraft} />}
          {step === 3 && <StyleStep d={d} set={setDraft} />}
        </motion.section>
      </AnimatePresence>

      {error && <p className="mt-6 rounded-xl bg-rose-soft border-2 border-rose px-4 py-3 font-semibold" role="alert">{error}</p>}

      <div className="sticky bottom-0 mt-10 -mx-5 px-5 py-4 bg-paper/90 backdrop-blur border-t-2 border-dashed border-ink/15 flex items-center justify-between gap-3">
        <Button variant="ghost" onClick={() => (step ? setStep(step - 1) : nav('/'))}>{step ? 'Back' : 'Home'}</Button>
        <div className="flex items-center gap-3">
          {blocker && <span className="text-sm text-ink-soft hidden sm:block">{blocker}</span>}
          {step < 3
            ? <Button onClick={() => setStep(step + 1)} disabled={!!blocker}>Next</Button>
            : <Button size="lg" onClick={submit} disabled={!!blocker || making}>Make my plan</Button>}
        </div>
      </div>
      <AnimatePresence>{making && <Making />}</AnimatePresence>
    </main>
  )
}

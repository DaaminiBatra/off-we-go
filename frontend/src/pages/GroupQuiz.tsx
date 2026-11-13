import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { Lock } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Button, Chip, Choice, Note } from '../components/ui'
import { api } from '../lib/api'
import { getTokens, groupApi, setTokens, windowDates, type GroupAnswers, type GroupView } from '../lib/group'
import type { Meta } from '../lib/types'
import { VibeStep } from './Plan'

const STEPS = ['Vibe', 'Style', 'Budget', 'Dates']
const blank = (): GroupAnswers => ({
  themes: {}, avoid: [], pace: 'balanced', food_pref: 'local', meals: ['lunch', 'dinner'],
  morning_person: false, niche: 0.4, budget_max: null, dates: [],
})

function JoinCard({ group, onJoined }: { group: GroupView; onJoined: () => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  return (
    <form className="sticker p-6 max-w-md -rotate-1" onSubmit={async (e) => {
      e.preventDefault()
      setBusy(true)
      try {
        const r = await groupApi.join(group.id, name.trim())
        setTokens(group.id, { member: r.member_token })
        onJoined()
      } catch (x) { setErr((x as Error).message); setBusy(false) }
    }}>
      <p className="font-hand text-2xl">{group.organiser_name} invited you</p>
      <h1 className="font-display text-3xl mt-1">{group.title}</h1>
      <p className="text-ink-soft mt-2">A {group.days}-day trip. Two minutes of taps, no sign-up. Your budget stays private.</p>
      <label className="block mt-5">
        <span className="font-bold">What should we call you?</span>
        <input autoFocus required maxLength={40} value={name} onChange={(e) => setName(e.target.value)}
          className="mt-1 w-full rounded-xl border-2 border-ink/25 bg-card px-3 py-2.5 font-semibold" />
      </label>
      {err && <p className="text-rose font-semibold mt-2" role="alert">{err}</p>}
      <Button className="mt-5" type="submit" disabled={!name.trim() || busy}>{busy ? 'Joining…' : 'Join and start the quiz'}</Button>
    </form>
  )
}

function Calendar({ start, end, value, onChange }: { start: string; end: string; value: string[]; onChange: (v: string[]) => void }) {
  const dates = useMemo(() => windowDates(start, end), [start, end])
  const set = new Set(value)
  const first = new Date(dates[0] + 'T00:00:00')
  const lead = (first.getDay() + 6) % 7 // Monday-first grid
  const toggle = (d: string) => onChange(set.has(d) ? value.filter((x) => x !== d) : [...value, d].sort())
  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-3">
        <Chip selected={value.length === dates.length} onClick={() => onChange(dates)}>I'm free any day</Chip>
        <Chip onClick={() => onChange(dates.filter((d) => [0, 5, 6].includes(new Date(d + 'T00:00:00').getDay())))}>Fri to Sun only</Chip>
        {value.length > 0 && <Chip onClick={() => onChange([])}>Clear</Chip>}
      </div>
      <p className="text-sm text-ink-soft mb-3">Leave it empty if any day works for you.</p>
      <p className="font-bold mb-2">{first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</p>
      <div className="grid grid-cols-7 gap-1.5 max-w-md" role="group" aria-label="Days you're free">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} className="text-center text-xs font-bold text-ink-faint">{d}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`x${i}`} />)}
        {dates.map((d) => {
          const on = set.has(d)
          const day = new Date(d + 'T00:00:00')
          return (
            <button key={d} type="button" aria-pressed={on} onClick={() => toggle(d)}
              aria-label={day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
              className={clsx('aspect-square rounded-xl border-2 font-bold text-sm transition-colors cursor-pointer',
                on ? 'bg-teal text-white border-ink' : 'bg-card border-ink/15 hover:border-ink/60')}>
              {day.getDate()}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export default function GroupQuiz() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const nav = useNavigate()
  const [group, setGroup] = useState<GroupView | null>(null)
  const [meta, setMeta] = useState<Meta | null>(null)
  const [a, setA] = useState<GroupAnswers>(blank)
  const [step, setStep] = useState(0)
  const [err, setErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    groupApi.get(id).then((g) => {
      setGroup(g)
      if (g.me?.answers?.done) setA({ ...blank(), ...g.me.answers } as GroupAnswers)
    }).catch((e) => setErr(e.message))
    api.meta().then(setMeta).catch(() => {})
  }, [id, reload])

  if (err && !group) return <p className="max-w-xl mx-auto px-5 py-20 text-center">{err}</p>
  if (!group || !meta) return <div className="max-w-2xl mx-auto px-5 py-16 animate-pulse"><div className="h-64 bg-paper-deep rounded-2xl" /></div>
  if (group.status === 'locked') { nav(`/g/${id}`, { replace: true }); return null }
  if (!getTokens(id).member || !group.me) return <main className="max-w-2xl mx-auto px-5 py-12"><JoinCard group={group} onJoined={() => setReload((r) => r + 1)} /></main>

  const set = (p: Partial<GroupAnswers>) => setA((x) => ({ ...x, ...p }))
  const blocker = step === 2 && !a.budget_max ? 'Add your budget - only the planner sees it.' : null

  const submit = async () => {
    setSaving(true)
    setErr(null)
    try {
      await groupApi.answer(id, a)
      nav(`/g/${id}${params.get('new') ? '?share=1' : ''}`)
    } catch (e) { setErr((e as Error).message); setSaving(false) }
  }

  return (
    <main className="max-w-3xl mx-auto px-5 pt-6 pb-10">
      <p className="text-sm text-ink-soft">{group.title}, quiz for <b>{group.me.name}</b></p>
      <div className="mt-3 flex gap-1.5" aria-hidden="true">
        {STEPS.map((s, i) => <div key={s} className={clsx('h-2 flex-1 rounded-full', i <= step ? 'bg-teal' : 'bg-paper-deep')} />)}
      </div>
      <AnimatePresence mode="wait">
        <motion.section key={step} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.2 }} className="mt-8">
          <h1 className="font-display text-3xl sm:text-4xl mb-1">
            {['What do you love on a trip?', 'How do you like to travel?', 'What can you spend?', 'When are you free?'][step]}
          </h1>
          <Note className="mb-6">{['tap, then give hearts', 'quick ones', 'just between you and the planner', `${group.days} days somewhere in here`][step]}</Note>

          {step === 0 && <VibeStep meta={meta} d={a} set={set} />}

          {step === 1 && (
            <div className="space-y-7">
              <Choice label="Pace" value={a.pace} onChange={(v) => set({ pace: v })} options={[
                { value: 'relaxed', label: 'Relaxed' }, { value: 'balanced', label: 'Balanced' }, { value: 'packed', label: 'Packed' }]} />
              <Choice label="Mornings" value={a.morning_person ? 'y' : 'n'} onChange={(v) => set({ morning_person: v === 'y' })} options={[
                { value: 'y', label: '🌅 Early bird' }, { value: 'n', label: '😴 Not a morning person' }]} />
              <Choice label="Food" value={a.food_pref} onChange={(v) => set({ food_pref: v })} options={[
                { value: 'veg', label: 'Vegetarian' }, { value: 'jain', label: 'Jain' }, { value: 'nonveg', label: 'Non-veg' }, { value: 'local', label: 'Anything local' }]} />
              <div>
                <p className="font-bold mb-2">Meals you'd eat out</p>
                <div className="flex flex-wrap gap-2">
                  {[['breakfast', '🍳 Breakfast'], ['lunch', '🍛 Lunch'], ['dinner', '🍲 Dinner'], ['cafe', '☕ Café break']].map(([k, l]) => (
                    <Chip key={k} selected={a.meals.includes(k)} onClick={() => set({ meals: a.meals.includes(k) ? a.meals.filter((m) => m !== k) : [...a.meals, k] })}>{l}</Chip>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="sticker p-6 max-w-md">
              <p className="flex items-center gap-2 font-bold"><Lock size={18} />Private to you</p>
              <p className="text-sm text-ink-soft mt-1">Nobody in the group sees this number. The planner only uses it to keep every option affordable for everyone.</p>
              <label className="block mt-4">
                <span className="text-sm text-ink-soft">Most I'd spend on this trip, all-in (₹ per person)</span>
                <input type="number" inputMode="numeric" min={500} step={500} value={a.budget_max ?? ''} placeholder="15000"
                  onChange={(e) => set({ budget_max: e.target.value ? Math.max(1, +e.target.value) : null })}
                  className="mt-1 w-full rounded-xl border-2 border-ink/25 bg-card px-3 py-3 font-display text-2xl" />
              </label>
              <div className="flex flex-wrap gap-2 mt-3">
                {[8000, 15000, 25000, 50000].map((v) => <Chip key={v} selected={a.budget_max === v} onClick={() => set({ budget_max: v })}>₹{v.toLocaleString('en-IN')}</Chip>)}
              </div>
            </div>
          )}

          {step === 3 && <Calendar start={group.window.start} end={group.window.end} value={a.dates} onChange={(d) => set({ dates: d })} />}
        </motion.section>
      </AnimatePresence>

      {err && <p className="mt-6 rounded-xl bg-rose-soft border-2 border-rose px-4 py-3 font-semibold" role="alert">{err}</p>}
      <div className="sticky bottom-0 mt-10 -mx-5 px-5 py-4 bg-paper/90 backdrop-blur border-t-2 border-dashed border-ink/15 flex items-center justify-between gap-3">
        <Button variant="ghost" onClick={() => (step ? setStep(step - 1) : nav(`/g/${id}`))}>{step ? 'Back' : 'Skip for now'}</Button>
        <div className="flex items-center gap-3">
          {blocker && <span className="text-sm text-ink-soft hidden sm:block">{blocker}</span>}
          {step < 3
            ? <Button onClick={() => setStep(step + 1)} disabled={!!blocker}>Next</Button>
            : <Button size="lg" onClick={submit} disabled={saving}>{saving ? 'Saving…' : group.me.answers?.done ? 'Update my answers' : "I'm in!"}</Button>}
        </div>
      </div>
    </main>
  )
}

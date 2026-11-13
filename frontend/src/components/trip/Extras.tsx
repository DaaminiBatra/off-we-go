import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { Copy, MessageCircle, Send, Share2, Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../../lib/api'
import type { Day, Plan } from '../../lib/types'
import { Button, Chip } from '../ui'

/* ---------------------------------------------------------------- surprise slot */
export function SurpriseCard({ day, onAdd }: { day: Day; onAdd: (id: string) => void }) {
  if (!day.surprise) return null
  const { place, reason } = day.surprise
  return (
    <div className="rounded-2xl border-2 border-dashed border-rose bg-rose-soft/40 p-4 flex flex-wrap items-center gap-3 justify-between">
      <div className="min-w-0">
        <p className="font-hand text-xl leading-none">🎲 Surprise slot</p>
        <p className="font-bold mt-1">{place.name}</p>
        <p className="text-sm text-ink-soft">{reason}</p>
      </div>
      <Button size="sm" variant="soft" onClick={() => onAdd(place.id)}>Add to today</Button>
    </div>
  )
}

/* ---------------------------------------------------------------- plan B */
export function PlanB({ day, onUse }: { day: Day; onUse: () => void }) {
  const [open, setOpen] = useState(false)
  if (!day.plan_b) {
    return day.weather.condition === 'rain'
      ? <p className="text-sm rounded-xl bg-teal-soft/60 px-3 py-2">🌧️ Rain is likely today, so this plan already sticks to indoor places.</p>
      : null
  }
  return (
    <div className="rounded-2xl border-2 border-ink/20 bg-card/70">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full flex items-center justify-between p-4 cursor-pointer">
        <span className="font-bold">☔ Plan B if it rains</span>
        <span className="text-sm text-teal font-semibold">{open ? 'Hide' : 'Show'}</span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="px-4 pb-4">
              <p className="text-sm text-ink-soft">{day.plan_b.note}</p>
              <ol className="mt-2 space-y-1 text-sm">
                {day.plan_b.items.map((i) => (
                  <li key={`${i.id}-${i.start}`} className="flex gap-3"><span className="tabular-nums text-ink-soft w-12">{i.start}</span>{i.type === 'meal' ? '🍽️ ' : ''}{i.name}</li>
                ))}
              </ol>
              {day.plan_b.items.length > 0 && <Button size="sm" className="mt-3" onClick={onUse}>Switch today to Plan B</Button>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/* ---------------------------------------------------------------- live replanning */
const nowHHMM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

export function LivePanel({ day, onReplan, busy }: {
  day: Day; busy: boolean
  onReplan: (s: { now: string; late?: number; tired?: boolean; rain?: boolean }) => void
}) {
  const isToday = day.date === new Date().toISOString().slice(0, 10)
  const [now, setNow] = useState(isToday ? nowHHMM() : '13:00')
  return (
    <section className="sticker p-4" aria-labelledby="live-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="live-h" className="font-bold">On the trip? Replan the rest of today</h3>
        <label className="text-sm flex items-center gap-2">
          <span className="text-ink-soft">It's now</span>
          <input type="time" value={now} onChange={(e) => setNow(e.target.value)} className="rounded-lg border-2 border-ink/20 bg-card px-2 py-0.5 font-semibold" />
        </label>
      </div>
      <p className="text-sm text-ink-soft mt-1">Stops before this time count as done. Everything after is re-optimised.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Chip onClick={() => !busy && onReplan({ now, late: 120 })}>⏰ Running 2 hours late</Chip>
        <Chip onClick={() => !busy && onReplan({ now, tired: true })}>😮‍💨 Too tired, go easy</Chip>
        <Chip onClick={() => !busy && onReplan({ now, rain: true })}>🌧️ It's raining</Chip>
      </div>
    </section>
  )
}

/* ---------------------------------------------------------------- what's on */
export function WhatsOn({ plan }: { plan: Plan }) {
  const [events, setEvents] = useState<{ city: string; name: string; when: string; what: string; source: string }[] | null>(null)
  useEffect(() => {
    let ok = true
    Promise.all(plan.cities.map((c) => api.whatsOn(c.id, plan.dates.start, plan.dates.end)
      .then((r) => r.events.map((e) => ({ ...e, city: c.name }))).catch(() => [])))
      .then((all) => ok && setEvents(all.flat()))
    return () => { ok = false }
  }, [plan.cities, plan.dates.start, plan.dates.end])
  if (!events?.length) return null
  return (
    <section className="sticker p-5" aria-labelledby="on-h">
      <h2 id="on-h" className="font-display text-xl">What's on while you're there</h2>
      <p className="text-xs text-ink-soft mt-1">Unverified: dates of festivals shift every year, so check before you go.</p>
      <ul className="mt-3 space-y-3">
        {events.map((e) => (
          <li key={e.city + e.name}>
            <p className="font-bold">{e.name} <span className="font-normal text-ink-faint text-sm">({e.city}{e.when ? `, ${e.when}` : ''})</span></p>
            <p className="text-sm text-ink-soft">{e.what}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}

/* ---------------------------------------------------------------- story mode */
export function StoryModal({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  const [story, setStory] = useState<{ title: string; story: string } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => { api.story(plan.id).then(setStory).catch((e) => setErr(e.message)) }, [plan.id])
  const text = story ? `${story.title}\n\n${story.story}\n\n${window.location.href}` : ''
  return (
    <motion.div className="fixed inset-0 z-50 bg-ink/40 grid place-items-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.article role="dialog" aria-modal="true" aria-labelledby="story-h" onClick={(e) => e.stopPropagation()}
        initial={{ y: 30, rotate: -2 }} animate={{ y: 0, rotate: -1 }} className="sticker !bg-[#fffaf0] max-w-lg w-full p-6 sm:p-8 relative max-h-[85vh] overflow-y-auto">
        <span className="tape -top-3 left-1/2 -translate-x-1/2" />
        <button onClick={onClose} aria-label="Close" className="absolute right-3 top-3 p-2 cursor-pointer"><X size={18} /></button>
        {!story && !err && <p className="font-hand text-2xl animate-pulse">Writing your story…</p>}
        {err && <p className="text-rose font-semibold">{err}</p>}
        {story && (
          <>
            <p className="font-hand text-xl text-ink-soft">the trip, as you'll tell it</p>
            <h2 id="story-h" className="font-display text-3xl mt-1">{story.title}</h2>
            <p className="mt-4 leading-relaxed whitespace-pre-line">{story.story}</p>
            <div className="mt-6 flex flex-wrap gap-2">
              <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><Button size="sm"><Share2 size={15} />Share on WhatsApp</Button></a>
              <Button size="sm" variant="soft" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true) } catch { /* ignore */ } }}>
                <Copy size={15} />{copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </>
        )}
      </motion.article>
    </motion.div>
  )
}

/* ---------------------------------------------------------------- chat agent */
interface Msg { role: 'user' | 'assistant'; text: string; tools?: string[] }
const STARTERS = ['Swap something on day 1 for a museum', 'Skip breakfast every day', 'What should we do if it rains on day 2?', 'We\'re running 2 hours late today']

export function ChatDrawer({ plan, onPlan, onClose }: { plan: Plan; onPlan: (p: Plan, r: unknown) => void; onClose: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([{ role: 'assistant', text: `Hi! I can explain this plan or change it for you. The optimizer double-checks every change, so it stays doable.` }])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs])

  const send = async (text: string) => {
    if (!text.trim() || busy) return
    const next = [...msgs, { role: 'user' as const, text: text.trim() }]
    setMsgs(next)
    setInput('')
    setBusy(true)
    try {
      const r = await api.chat(plan.id, next.slice(1).map(({ role, text }) => ({ role, text })))
      setMsgs((m) => [...m, { role: 'assistant', text: r.reply, tools: r.tools_used }])
      if (r.changed && r.plan) onPlan(r.plan, r.request)
    } catch (e) {
      setMsgs((m) => [...m, { role: 'assistant', text: (e as Error).message }])
    } finally {
      setBusy(false)
    }
  }

  return (
    <motion.aside role="dialog" aria-label="Trip assistant" initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
      className="fixed z-40 bottom-4 right-4 left-4 sm:left-auto sm:w-[400px] h-[min(560px,80vh)] sticker !bg-paper flex flex-col overflow-hidden shadow-[var(--shadow-lift)]">
      <div className="flex items-center justify-between px-4 py-3 border-b-2 border-dashed border-ink/15">
        <p className="font-display text-lg flex items-center gap-2"><Sparkles size={18} />Ask the planner</p>
        <button onClick={onClose} aria-label="Close assistant" className="p-1.5 cursor-pointer"><X size={18} /></button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-3" aria-live="polite">
        {msgs.map((m, i) => (
          <div key={i} className={clsx('flex', m.role === 'user' && 'justify-end')}>
            <div className={clsx('max-w-[85%] rounded-2xl px-3 py-2 text-sm', m.role === 'user' ? 'bg-teal text-white rounded-br-sm' : 'bg-card border-2 border-ink/10 rounded-bl-sm')}>
              {m.text}
              {m.tools && m.tools.length > 0 && <p className="mt-1 text-[11px] opacity-60">checked: {[...new Set(m.tools)].join(', ').replaceAll('_', ' ')}</p>}
            </div>
          </div>
        ))}
        {busy && <p className="text-sm text-ink-soft animate-pulse">Thinking it through…</p>}
        {msgs.length === 1 && (
          <div className="flex flex-wrap gap-2">{STARTERS.map((s) => <Chip key={s} onClick={() => send(s)} className="text-xs">{s}</Chip>)}</div>
        )}
        <div ref={endRef} />
      </div>
      <form className="p-3 border-t-2 border-dashed border-ink/15 flex gap-2" onSubmit={(e) => { e.preventDefault(); send(input) }}>
        <label className="sr-only" htmlFor="chat-in">Message</label>
        <input id="chat-in" value={input} onChange={(e) => setInput(e.target.value)} maxLength={500} placeholder="e.g. drop the bungee jump"
          className="flex-1 rounded-xl border-2 border-ink/20 bg-card px-3 py-2 text-sm" />
        <Button size="sm" type="submit" disabled={busy || !input.trim()} aria-label="Send"><Send size={15} /></Button>
      </form>
    </motion.aside>
  )
}

export function ChatButton({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="fixed z-30 bottom-5 right-5 rounded-full bg-marigold border-2 border-ink shadow-[3px_4px_0_#22306b] px-4 py-3 font-bold flex items-center gap-2 cursor-pointer hover:-translate-y-0.5 transition-transform">
      <MessageCircle size={18} />Ask the planner
    </button>
  )
}

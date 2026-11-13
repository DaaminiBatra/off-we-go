import { motion, useReducedMotion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AutoRickshaw, Chai, Compass, Globe, MapPin, Mountains, Passport, RouteDivider, Suitcase } from '../components/doodles'
import { Button, Note } from '../components/ui'
import { wikiPhoto, type Photo } from '../lib/photos'
import { useDraft } from '../lib/store'

const CHAT = [
  { who: 'Ria', text: 'we NEED a trip this month', mine: false },
  { who: 'Kabir', text: 'yesss 🙌 where tho', mine: false },
  { who: 'Aman', text: "mountains? but my budget's tight", mine: false },
  { who: 'You', text: 'ok who is planning…', mine: true },
]

function HeroChat() {
  const reduce = useReducedMotion()
  const base = reduce ? 0 : 0.5
  return (
    <div className="relative mx-auto w-full max-w-sm" aria-hidden="true">
      <div className="sticker p-4 rotate-[1.5deg]">
        <div className="flex items-center gap-2 pb-3 mb-3 border-b-2 border-dashed border-ink/15">
          <div className="w-8 h-8 rounded-full bg-teal-soft grid place-items-center">🏕️</div>
          <div>
            <p className="font-bold text-sm leading-none">Trip pls 🙏</p>
            <p className="text-xs text-ink-faint">Ria, Kabir, Aman, You</p>
          </div>
        </div>
        <div className="space-y-2 min-h-[188px]">
          {CHAT.map((m, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ delay: base + i * (reduce ? 0 : 0.55), duration: 0.3 }}
              className={m.mine ? 'flex justify-end' : 'flex'}
            >
              <div className={`max-w-[80%] px-3 py-1.5 rounded-2xl text-sm ${m.mine ? 'bg-teal text-white rounded-br-sm' : 'bg-paper-deep rounded-bl-sm'}`}>
                {!m.mine && <span className="block text-[11px] font-bold text-ink-soft">{m.who}</span>}
                {m.text}
              </div>
            </motion.div>
          ))}
        </div>
      </div>
      {/* the plan lands as a stamped ticket */}
      <motion.div
        initial={{ opacity: 0, y: 40, rotate: -14 }}
        animate={{ opacity: 1, y: 0, rotate: -5 }}
        transition={{ delay: base + (reduce ? 0 : 2.6), type: 'spring', stiffness: 160, damping: 14 }}
        className="relative -mt-6 ml-6 mr-[-12px] sticker bg-marigold p-4 pr-16"
      >
        <span className="tape -top-3 left-8" />
        <p className="font-hand text-2xl leading-none">Off we go!</p>
        <p className="font-bold mt-1">Rishikesh, 3 days</p>
        <p className="text-sm">Rafting, Ganga aarti & cafés. About ₹6,800 each.</p>
        <motion.div
          initial={{ scale: 2.2, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: base + (reduce ? 0 : 3.2), type: 'spring', stiffness: 260, damping: 12 }}
          className="absolute -right-3 -top-4 w-[76px] h-[76px] rounded-full border-[3px] border-rose text-rose grid place-items-center font-display text-[13px] leading-tight text-center rotate-12 bg-card/80"
        >
          plan<br />sorted
        </motion.div>
      </motion.div>
    </div>
  )
}

const STEPS = [
  { icon: Compass, title: 'Tell us the vibe', text: 'Where, when, budget, and what you love: forts, food, rafting, quiet cafés. Two minutes, mostly taps.' },
  { icon: Suitcase, title: 'We do the maths', text: 'Opening hours, travel times, weather, meals and your budget. Every plan actually works on the ground.' },
  { icon: AutoRickshaw, title: 'Tweak and go', text: 'Drag stops around, skip breakfast, swap a café. Open any stop straight in Google Maps.' },
]

const DESTINATIONS: { id: string; country: string; name: string; wiki: string; line: string; themes: Record<string, number>; budget: number }[] = [
  { id: 'rishikesh', country: 'IN', name: 'Rishikesh', wiki: 'Lakshman Jhula', line: 'Rapids, yoga and river evenings', themes: { adventure: 5, wellness: 4, nature: 3 }, budget: 12000 },
  { id: 'mussoorie', country: 'IN', name: 'Mussoorie', wiki: 'Mussoorie', line: 'Misty walks and Landour bakeries', themes: { nature: 5, photography: 4, food: 3 }, budget: 14000 },
  { id: 'jaipur', country: 'IN', name: 'Jaipur', wiki: 'Jaipur', line: 'Forts, bazaars and pink sunsets', themes: { history: 5, markets: 4, photography: 3 }, budget: 13000 },
  { id: 'bangkok', country: 'TH', name: 'Bangkok', wiki: 'Bangkok', line: 'Temples by day, street food by night', themes: { food: 5, markets: 4, nightlife: 3 }, budget: 60000 },
]

function Postcard({ d, i, onPick }: { d: typeof DESTINATIONS[number]; i: number; onPick: () => void }) {
  const [photo, setPhoto] = useState<Photo | null>(null)
  useEffect(() => { wikiPhoto(d.wiki).then(setPhoto) }, [d.wiki])
  const tilt = ['-rotate-2', 'rotate-1', '-rotate-1', 'rotate-2'][i]
  return (
    <button onClick={onPick} className={`sticker text-left p-2.5 pb-3 ${tilt} hover:rotate-0 hover:-translate-y-1 transition-transform cursor-pointer`}>
      <div className="aspect-[4/3] rounded-lg overflow-hidden bg-teal-soft grid place-items-center relative">
        {photo ? <img src={photo.src} alt="" className="w-full h-full object-cover" loading="lazy" /> :
          (i % 2 ? <Mountains size={72} /> : <MapPin size={64} />)}
      </div>
      <p className="font-display text-xl mt-2 px-1">{d.name}</p>
      <p className="text-sm text-ink-soft px-1">{d.line}</p>
    </button>
  )
}

export default function Landing() {
  const nav = useNavigate()
  const setDraft = useDraft((s) => s.setDraft)
  const setStep = useDraft((s) => s.setStep)

  const quickStart = (d: typeof DESTINATIONS[number]) => {
    setDraft({ country: d.country, cities: [d.id], themes: d.themes, budget_max: d.budget,
      budget_min: Math.round(d.budget * 0.6), days: 3 })
    setStep(1)
    nav('/plan')
  }

  return (
    <main>
      <section className="max-w-6xl mx-auto px-5 pt-10 sm:pt-16 grid md:grid-cols-[1.15fr_1fr] gap-12 items-center">
        <div>
          <h1 className="font-display text-[2.6rem] leading-[1.05] sm:text-6xl text-ink">
            Your group chat said “let’s go”.
          </h1>
          <p className="mt-5 text-xl sm:text-2xl text-ink-soft max-w-xl">
            We make sure you actually do. Off We Go turns a vague plan into a day-by-day trip that fits your budget, your vibe and real opening hours.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button size="lg" onClick={() => nav('/plan')}>Plan a trip</Button>
            <Button size="lg" variant="soft" onClick={() => nav('/friends')}>Plan with friends</Button>
          </div>
          <Note className="mt-4 -rotate-1">free, no sign-up, India and abroad ✈️</Note>
        </div>
        <HeroChat />
      </section>

      <RouteDivider className="max-w-5xl mx-auto mt-16 px-5 block" />

      <section className="max-w-6xl mx-auto px-5 mt-10" aria-labelledby="how">
        <h2 id="how" className="font-display text-3xl sm:text-4xl">How it works</h2>
        <ol className="mt-8 grid md:grid-cols-3 gap-6">
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative sticker p-6 pt-7">
              <span className="absolute -top-4 -left-3 w-9 h-9 rounded-full bg-rose border-2 border-ink grid place-items-center font-display text-lg">{i + 1}</span>
              <s.icon size={64} />
              <h3 className="font-bold text-xl mt-3">{s.title}</h3>
              <p className="text-ink-soft mt-1.5">{s.text}</p>
            </li>
          ))}
        </ol>
        <EvalTeaser />
      </section>

      <section className="max-w-6xl mx-auto px-5 mt-20" aria-labelledby="try">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="try" className="font-display text-3xl sm:text-4xl">Start from a postcard</h2>
            <p className="text-ink-soft mt-2">Pick one and we'll pre-fill the vibe. You can change everything.</p>
          </div>
          <div className="hidden sm:flex gap-3 text-ink-soft"><Chai size={44} /><Passport size={44} /><Globe size={44} /></div>
        </div>
        <div className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-5">
          {DESTINATIONS.map((d, i) => <Postcard key={d.id} d={d} i={i} onPick={() => quickStart(d)} />)}
        </div>
        <p className="text-xs text-ink-faint mt-3">Photos: Wikimedia Commons via Wikipedia.</p>
      </section>
    </main>
  )
}

/** One-line proof from the evaluation harness, if results have been published. */
function EvalTeaser() {
  const [r, setR] = useState<{ n_paired: number; offwego: { any_core: number }; llm: { any_core: number } | null } | null>(null)
  useEffect(() => { fetch('/eval-results.json').then((x) => (x.ok ? x.json() : null)).then(setR).catch(() => {}) }, [])
  if (!r?.llm) return null
  const pct = (x: number) => `${Math.round(x * 100)}%`
  return (
    <p className="mt-8 rounded-2xl border-2 border-dashed border-ink/30 px-5 py-4 text-ink-soft">
      We tested it on {r.n_paired} trips against a chatbot given the same data: <b className="text-ink">{pct(r.llm.any_core)}</b> of the chatbot's plans
      had a closed place, impossible timing, a blown budget or an overpacked day. Off We Go's: <b className="text-ink">{pct(r.offwego.any_core)}</b>.{' '}
      <Link to="/results" className="font-semibold text-teal underline underline-offset-4">See how we tested</Link>
    </p>
  )
}

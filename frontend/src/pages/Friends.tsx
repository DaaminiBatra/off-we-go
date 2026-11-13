import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Chai, Passport, Suitcase } from '../components/doodles'
import { Button, Chip, Choice, Note } from '../components/ui'
import { api } from '../lib/api'
import { groupApi, setTokens } from '../lib/group'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** The next 6 months as date windows (a month at a time keeps it simple to tap). */
function monthWindows() {
  const now = new Date()
  return Array.from({ length: 6 }, (_, i) => {
    const first = new Date(now.getFullYear(), now.getMonth() + i, 1)
    const start = i === 0 ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) : first
    const end = new Date(first.getFullYear(), first.getMonth() + 1, 0)
    return { label: `${MONTHS[first.getMonth()]}${first.getFullYear() !== now.getFullYear() ? ` ${first.getFullYear()}` : ''}`, start: iso(start), end: iso(end) }
  }).filter((w) => w.start <= w.end)
}

export default function Friends() {
  const nav = useNavigate()
  const windows = monthWindows()
  const [name, setName] = useState('')
  const [title, setTitle] = useState('')
  const [origin, setOrigin] = useState('delhi')
  const [origins, setOrigins] = useState<{ id: string; name: string }[]>([])
  const [days, setDays] = useState(3)
  const [win, setWin] = useState(windows[1] ?? windows[0])
  const [scope, setScope] = useState<'IN' | 'abroad' | 'any'>('IN')
  const [deadline, setDeadline] = useState('48')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { api.meta().then((m) => setOrigins(m.origins)).catch(() => {}) }, [])

  const create = async () => {
    setBusy(true)
    setError(null)
    try {
      const g = await groupApi.create({
        organiser_name: name.trim(), title: title.trim(), origin, days,
        window_start: win.start, window_end: win.end, scope, deadline_hours: +deadline,
      })
      setTokens(g.id, { member: g.member_token, organiser: g.organiser_token })
      nav(`/g/${g.id}/quiz?new=1`)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <main className="max-w-2xl mx-auto px-5 pt-8 pb-16">
      <div className="flex gap-2"><Suitcase size={52} /><Chai size={52} /><Passport size={52} /></div>
      <h1 className="font-display text-4xl sm:text-5xl mt-4">Plan with friends</h1>
      <p className="text-lg text-ink-soft mt-3">
        Start a trip in 30 seconds and drop the link in your group chat. Everyone takes a two-minute quiz,
        budgets stay private, you vote on three options, and the pick is fair to the whole gang.
      </p>

      <form className="mt-10 space-y-7" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create() }}>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="font-bold">Your name</span>
            <input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="Daamini"
              className="mt-1 w-full rounded-xl border-2 border-ink/25 bg-card px-3 py-2.5 font-semibold" />
          </label>
          <label className="block">
            <span className="font-bold">Trip name <span className="font-normal text-ink-soft">(optional)</span></span>
            <input maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="December escape"
              className="mt-1 w-full rounded-xl border-2 border-ink/25 bg-card px-3 py-2.5 font-semibold" />
          </label>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="font-bold">Leaving from</span>
            <select value={origin} onChange={(e) => setOrigin(e.target.value)}
              className="mt-1 w-full rounded-xl border-2 border-ink/25 bg-card px-3 py-2.5 font-semibold">
              {(origins.length ? origins : [{ id: 'delhi', name: 'New Delhi' }]).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          <div>
            <span className="font-bold block">How many days?</span>
            <div className="mt-1 inline-flex items-center rounded-xl border-2 border-ink bg-card overflow-hidden">
              <button type="button" aria-label="Fewer days" className="px-4 py-2 text-xl font-bold hover:bg-paper-deep cursor-pointer" onClick={() => setDays(Math.max(1, days - 1))}>−</button>
              <span className="px-3 font-display text-2xl min-w-12 text-center" aria-live="polite">{days}</span>
              <button type="button" aria-label="More days" className="px-4 py-2 text-xl font-bold hover:bg-paper-deep cursor-pointer" onClick={() => setDays(Math.min(14, days + 1))}>+</button>
            </div>
          </div>
        </div>

        <div>
          <span className="font-bold block mb-2">Roughly when?</span>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Month">
            {windows.map((w) => <Chip key={w.start} selected={w.start === win.start} onClick={() => setWin(w)}>{w.label}</Chip>)}
          </div>
          <p className="text-sm text-ink-soft mt-2">Everyone marks the days they're free in this month, and we find the dates that work.</p>
        </div>

        <Choice label="Where can we go?" value={scope} onChange={setScope} options={[
          { value: 'IN', label: '🇮🇳 Within India' }, { value: 'abroad', label: '✈️ Abroad' }, { value: 'any', label: '🌏 Surprise us' },
        ]} />

        <Choice label="Answers and votes due in" value={deadline} onChange={setDeadline} options={[
          { value: '24', label: '1 day' }, { value: '48', label: '2 days' }, { value: '72', label: '3 days' }, { value: '168', label: 'A week' },
        ]} />

        {error && <p className="rounded-xl bg-rose-soft border-2 border-rose px-4 py-3 font-semibold" role="alert">{error}</p>}
        <div className="flex items-center gap-4">
          <Button size="lg" type="submit" disabled={!name.trim() || busy}>{busy ? 'Creating…' : 'Start the group'}</Button>
          <Note>next: your own 2-minute quiz</Note>
        </div>
      </form>
    </main>
  )
}

import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, Copy, Crown, Lock, Share2, Users } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { MapPin, Mountains, RouteDivider } from '../components/doodles'
import { Button, Note } from '../components/ui'
import { money, prettyDate } from '../lib/format'
import { getTokens, groupApi, shareLink, timeLeft, whatsappUrl, type GroupOption, type GroupView } from '../lib/group'
import { wikiPhoto, type Photo } from '../lib/photos'

const PHOTO_TITLE: Record<string, string> = { rishikesh: 'Lakshman Jhula', mussoorie: 'Mussoorie', jaipur: 'Jaipur', bangkok: 'Bangkok' }

/** Live updates: a WebSocket pings us when anything changes; polling is the fallback. */
function useLiveGroup(id: string) {
  const [group, setGroup] = useState<GroupView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const refresh = useCallback(() => groupApi.get(id).then((g) => { setGroup(g); setError(null) }).catch((e) => setError(e.message)), [id])
  useEffect(() => {
    refresh()
    let ws: WebSocket | null = null
    let poll: ReturnType<typeof setInterval> | null = null
    let alive = true
    const startPolling = () => { if (!poll) poll = setInterval(refresh, 10_000) }
    try {
      ws = new WebSocket(groupApi.socketUrl(id))
      ws.onmessage = () => refresh()
      ws.onerror = startPolling
      ws.onclose = () => { if (alive) startPolling() }
    } catch { startPolling() }
    const keepAlive = setInterval(() => { try { ws?.readyState === 1 && ws.send('ping') } catch { /* ignore */ } }, 25_000)
    return () => { alive = false; ws?.close(); if (poll) clearInterval(poll); clearInterval(keepAlive) }
  }, [id, refresh])
  return { group, error, refresh }
}

function CityPhoto({ cityId, name }: { cityId: string; name: string }) {
  const [p, setP] = useState<Photo | null>(null)
  useEffect(() => { wikiPhoto(PHOTO_TITLE[cityId] ?? name).then(setP) }, [cityId, name])
  return p
    ? <img src={p.src} alt="" className="w-full h-full object-cover" loading="lazy" />
    : <div className="w-full h-full grid place-items-center bg-teal-soft"><Mountains size={72} /></div>
}

function Share({ group, open }: { group: GroupView; open: boolean }) {
  const [copied, setCopied] = useState(false)
  const link = shareLink(group.id)
  const text = `${group.organiser_name} is planning "${group.title}" (${group.days} days). Take the 2-minute quiz so we actually go this time 👉 ${link}`
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* ignore */ }
  }
  return (
    <section className={clsx('sticker p-5 !bg-[#ffe9b0]', open && 'ring-4 ring-marigold')} aria-labelledby="share-h">
      <h2 id="share-h" className="font-display text-xl">Invite the gang</h2>
      <p className="text-sm text-ink-soft mt-1">Drop this in your group chat. No sign-up for anyone.</p>
      <div className="mt-3 flex items-center gap-2 rounded-xl border-2 border-ink/20 bg-card px-3 py-2">
        <span className="truncate text-sm font-semibold flex-1">{link}</span>
        <button onClick={copy} className="shrink-0 p-1 cursor-pointer" aria-label="Copy link">{copied ? <Check size={18} /> : <Copy size={18} />}</button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <a href={whatsappUrl(text)} target="_blank" rel="noreferrer"><Button size="sm"><Share2 size={15} />Share on WhatsApp</Button></a>
        {'share' in navigator && <Button size="sm" variant="soft" onClick={() => navigator.share({ title: group.title, text, url: link }).catch(() => {})}>More options</Button>}
      </div>
    </section>
  )
}

function OptionCard({ o, group, i, onVote, voting }: { o: GroupOption; group: GroupView; i: number; onVote: () => void; voting: boolean }) {
  const mine = group.me?.vote === o.id
  const total = group.members.length
  return (
    <motion.article layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08 }}
      className={clsx('sticker overflow-hidden flex flex-col', mine && 'ring-4 ring-teal', i % 2 ? 'sm:rotate-1' : 'sm:-rotate-1')}>
      <div className="h-40 relative">
        <CityPhoto cityId={o.cities[0].id} name={o.cities[0].name} />
        <span className="absolute top-2 left-2 text-xs font-bold bg-card/95 border border-ink/30 rounded-full px-2 py-0.5">{o.emoji} {o.title}</span>
      </div>
      <div className="p-4 flex-1 flex flex-col">
        <h3 className="font-display text-2xl leading-tight">{o.cities.map((c) => c.name).join(' + ')}</h3>
        <p className="text-sm text-ink-soft">{o.cities[0].region}{o.country !== 'IN' ? ` (abroad)` : ''}</p>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <div><dt className="text-ink-soft">About, per person</dt><dd className="font-bold">{money(o.cost_pp_inr, 'INR')}</dd></div>
          <div><dt className="text-ink-soft">Group match</dt><dd className="font-bold">{Math.round(o.group_match * 100)}%</dd></div>
          {o.my_match !== null && <div><dt className="text-ink-soft">Your match</dt><dd className="font-bold">{Math.round(o.my_match * 100)}%</dd></div>}
          <div><dt className="text-ink-soft">Budget</dt><dd className={clsx('font-bold', o.fits_budget ? 'text-teal' : 'text-rose')}>{o.fits_budget ? 'Fits everyone ✓' : 'A stretch for someone'}</dd></div>
        </dl>
        <div className="mt-3" aria-label={`${o.votes} of ${total} votes`}>
          <div className="flex gap-1">{group.members.map((_, k) => <span key={k} className={clsx('h-2 flex-1 rounded-full', k < o.votes ? 'bg-teal' : 'bg-paper-deep')} />)}</div>
          <p className="text-xs text-ink-soft mt-1">{o.votes} vote{o.votes === 1 ? '' : 's'}</p>
        </div>
        <div className="mt-auto pt-4">
          {group.status === 'voting' && group.me && (
            <Button className="w-full" variant={mine ? 'soft' : 'primary'} onClick={onVote} disabled={voting || mine}>
              {mine ? <><Check size={16} />Your vote</> : 'Vote for this'}
            </Button>
          )}
        </div>
      </div>
    </motion.article>
  )
}

export default function Group() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const nav = useNavigate()
  const { group, error, refresh } = useLiveGroup(id)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [, tick] = useState(0)
  const shareRef = useRef<HTMLDivElement>(null)

  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30_000); return () => clearInterval(t) }, [])
  useEffect(() => { if (params.get('share')) shareRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [params, group?.id])

  const act = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label); setMsg(null)
    try { await fn(); await refresh() } catch (e) { setMsg((e as Error).message) } finally { setBusy(null) }
  }

  if (error && !group) return (
    <main className="max-w-xl mx-auto px-5 py-20 text-center">
      <MapPin size={80} className="mx-auto" />
      <h1 className="font-display text-3xl mt-4">Can't open this group</h1>
      <p className="text-ink-soft mt-2">{error}</p>
      <Link to="/friends"><Button className="mt-6">Start a new group</Button></Link>
    </main>
  )
  if (!group) return <div className="max-w-5xl mx-auto px-5 py-16 animate-pulse"><div className="h-72 bg-paper-deep rounded-2xl" /></div>

  const joined = !!getTokens(id).member && !!group.me
  const answered = group.members.filter((m) => m.answered).length
  const voted = group.members.filter((m) => m.voted).length
  const pendingAnswer = group.members.filter((m) => !m.answered).map((m) => m.name)
  const pendingVote = group.members.filter((m) => !m.voted).map((m) => m.name)
  const nudge = group.status === 'collecting'
    ? `Quick nudge for ${pendingAnswer.join(', ')}: 2-minute quiz for "${group.title}" closes in ${timeLeft(group.deadline)} 👉 ${shareLink(group.id)}`
    : `${voted} of ${group.members.length} have voted for "${group.title}". ${pendingVote.join(', ')}, your vote decides it 👉 ${shareLink(group.id)}`

  return (
    <main className="max-w-6xl mx-auto px-5 pt-6 pb-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Note>{group.organiser_name}'s group trip</Note>
          <h1 className="font-display text-4xl sm:text-5xl">{group.title}</h1>
          <p className="mt-2 text-ink-soft">
            {group.days} days, somewhere between {prettyDate(group.window.start)} and {prettyDate(group.window.end)}.
            {group.status !== 'locked' && <> Closes in <b>{timeLeft(group.deadline)}</b>.</>}
          </p>
        </div>
        {joined && group.status !== 'locked' && (
          <Button variant="soft" onClick={() => nav(`/g/${id}/quiz`)}>{group.me?.answers?.done ? 'Edit my answers' : 'Take the quiz'}</Button>
        )}
      </div>

      {!joined && group.status !== 'locked' && (
        <div className="mt-6 sticker p-5 !bg-teal-soft flex flex-wrap items-center justify-between gap-3">
          <p className="font-bold">{group.organiser_name} invited you to plan this trip together.</p>
          <Button onClick={() => nav(`/g/${id}/quiz`)}>Join the trip</Button>
        </div>
      )}

      {/* locked: the result */}
      {group.status === 'locked' && group.result && (
        <motion.section initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
          className="mt-8 sticker !bg-marigold p-6 sm:p-8 relative overflow-hidden">
          <span className="tape -top-2 left-10" />
          <p className="font-hand text-3xl">It's decided. Off you go!</p>
          <h2 className="font-display text-4xl sm:text-5xl mt-2">{group.result.emoji} {group.result.cities.join(' + ')}</h2>
          <p className="mt-3 text-lg">
            {prettyDate(group.result.dates.start)} to {prettyDate(group.result.dates.end)}
            {group.result.dates.everyone ? ', and everyone can make it.' : `. ${group.result.dates.missing.join(', ')} can't make these dates - this was the best overlap.`}
          </p>
          <p className="mt-2 font-semibold">{group.result.reason}</p>
          <p className="mt-1 text-sm">{group.result.votes} of {group.result.voters} votes. Fairness score {Math.round(group.result.fairness * 100)}%, a measure of how happy the least-excited person is with it.</p>
          <Link to={`/trip/${group.result.trip_id}`}><Button size="lg" variant="soft" className="mt-5">See the full plan</Button></Link>
        </motion.section>
      )}

      <div className="mt-8 grid lg:grid-cols-[1fr_340px] gap-6 items-start">
        <div className="space-y-6">
          {group.status === 'collecting' && (
            <section className="sticker p-6">
              <h2 className="font-display text-2xl">Waiting for answers</h2>
              <p className="text-ink-soft mt-1">
                {answered} of {group.members.length} {group.members.length === 1 ? 'person has' : 'people have'} taken the quiz.
                {group.is_organiser ? ' Show trip options whenever you like; waiting for everyone gives a fairer pick.' : ` ${group.organiser_name} will reveal three options soon.`}
              </p>
              <div className="mt-4 h-3 rounded-full bg-paper-deep overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={group.members.length} aria-valuenow={answered}>
                <div className="h-full bg-teal transition-all" style={{ width: `${(answered / Math.max(1, group.members.length)) * 100}%` }} />
              </div>
              {group.is_organiser && (
                <Button className="mt-5" onClick={() => act('options', () => groupApi.options(id))} disabled={!!busy || answered === 0}>
                  {busy === 'options' ? 'Finding options…' : 'Show trip options'}
                </Button>
              )}
            </section>
          )}

          {group.options.length > 0 && (
            <section aria-labelledby="opt-h">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 id="opt-h" className="font-display text-2xl">Three ways to go</h2>
                  <p className="text-ink-soft">
                    {group.status === 'voting' ? `${voted} of ${group.members.length} voted. The final pick favours the option nobody hates, not just the most votes.` : 'How the group voted.'}
                  </p>
                </div>
                {group.is_organiser && group.status === 'voting' && (
                  <div className="flex gap-2">
                    {group.options_stale && <Button variant="soft" size="sm" onClick={() => act('options', () => groupApi.options(id))} disabled={!!busy}>Refresh with new answers</Button>}
                    <Button size="sm" onClick={() => act('lock', () => groupApi.lock(id))} disabled={!!busy}>
                      <Lock size={15} />{busy === 'lock' ? 'Locking…' : 'Lock it in'}
                    </Button>
                  </div>
                )}
              </div>
              {group.budget_note && <p className="mt-3 text-sm bg-rose-soft/60 border-2 border-rose/50 rounded-xl px-3 py-2">{group.budget_note}</p>}
              <div className="mt-5 grid md:grid-cols-3 gap-5">
                {group.options.map((o, i) => (
                  <OptionCard key={o.id} o={o} i={i} group={group} voting={!!busy}
                    onVote={() => act('vote', () => groupApi.vote(id, o.id))} />
                ))}
              </div>
            </section>
          )}
          {msg && <p className="rounded-xl bg-rose-soft border-2 border-rose px-4 py-3 font-semibold" role="alert">{msg}</p>}
        </div>

        <aside className="space-y-6">
          {group.status !== 'locked' && <div ref={shareRef}><Share group={group} open={!!params.get('share')} /></div>}
          <section className="sticker p-5" aria-labelledby="who-h">
            <h2 id="who-h" className="font-display text-xl flex items-center gap-2"><Users size={20} />Who's in ({group.members.length})</h2>
            <ul className="mt-3 space-y-2">
              <AnimatePresence initial={false}>
                {group.members.map((m) => (
                  <motion.li key={m.id} layout initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-semibold">
                      <span className="w-8 h-8 rounded-full bg-paper-deep border-2 border-ink/30 grid place-items-center text-sm">{m.name[0]?.toUpperCase()}</span>
                      {m.name}{m.is_me && <span className="text-ink-faint font-normal">(you)</span>}
                      {m.name === group.organiser_name && <Crown size={14} className="text-marigold-deep" aria-label="organiser" />}
                    </span>
                    <span className="text-xs font-bold">
                      {group.status === 'voting' ? (m.voted ? <span className="text-teal">voted</span> : <span className="text-ink-faint">not voted</span>)
                        : m.answered ? <span className="text-teal">✓ done</span> : <span className="text-ink-faint">pending</span>}
                    </span>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
            {group.status !== 'locked' && (group.status === 'collecting' ? pendingAnswer.length : pendingVote.length) > 0 && (
              <a href={whatsappUrl(nudge)} target="_blank" rel="noreferrer" className="block mt-4">
                <Button size="sm" variant="soft" className="w-full">Nudge the slowpokes on WhatsApp</Button>
              </a>
            )}
            <p className="mt-3 text-xs text-ink-faint flex items-center gap-1"><Lock size={12} />Budgets are private. Nobody sees anyone else's.</p>
          </section>
        </aside>
      </div>
      <RouteDivider className="mt-14 block" />
    </main>
  )
}

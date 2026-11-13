import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { AutoRickshaw, PaperPlane } from './doodles'

export function Header() {
  return (
    <header className="max-w-6xl mx-auto px-5 pt-5 pb-2 flex items-center justify-between">
      <Link to="/" className="flex items-center gap-2 group" aria-label="Off We Go home">
        <PaperPlane size={36} className="group-hover:-rotate-6 transition-transform" />
        <span className="font-display text-2xl text-ink">Off We Go</span>
      </Link>
      <nav className="flex items-center gap-1 text-sm font-semibold">
        <Link to="/plan" className="px-3 py-2 rounded-lg hover:bg-paper-deep">Plan a trip</Link>
        <Link to="/friends" className="px-3 py-2 rounded-lg hover:bg-paper-deep hidden sm:block">Plan with friends</Link>
        <Link to="/results" className="px-3 py-2 rounded-lg hover:bg-paper-deep hidden md:block">How well it plans</Link>
      </nav>
    </header>
  )
}

export function Footer() {
  return (
    <footer className="mt-24 border-t-2 border-dashed border-ink/20">
      <div className="max-w-6xl mx-auto px-5 py-8 flex flex-col sm:flex-row gap-3 sm:items-center justify-between text-sm text-ink-soft">
        <p>
          Built by <span className="font-bold text-ink">Daamini Batra</span>, say hi on{' '}
          <a className="underline decoration-marigold decoration-2 underline-offset-4 hover:text-ink" href="https://www.linkedin.com/in/daamini-batra/" target="_blank" rel="noreferrer">LinkedIn</a>
          {' · '}<Link to="/results" className="underline decoration-marigold decoration-2 underline-offset-4 hover:text-ink">How well it plans</Link>
          {' · '}<a className="underline decoration-marigold decoration-2 underline-offset-4 hover:text-ink" href="https://github.com/DaaminiBatra/off-we-go" target="_blank" rel="noreferrer">Code</a>
        </p>
        <p className="text-xs">
          Map data © <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors. Photos via Wikimedia Commons. Weather by Open-Meteo.
        </p>
      </div>
    </footer>
  )
}

/** Render's free tier sleeps after 15 minutes. If the API is slow to answer,
 *  show a friendly wake-up screen instead of a broken page. */
export function WakeUpGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<'checking' | 'waking' | 'ready' | 'down'>('checking')
  useEffect(() => {
    let alive = true
    const slow = setTimeout(() => alive && setState((s) => (s === 'checking' ? 'waking' : s)), 1800)
    const ping = (tries: number) => {
      api.health()
        .then(() => alive && setState('ready'))
        .catch(() => {
          if (!alive) return
          if (tries > 0) setTimeout(() => ping(tries - 1), 4000)
          else setState('down')
        })
    }
    ping(3)
    return () => { alive = false; clearTimeout(slow) }
  }, [])

  return (
    <>
      {children}
      <AnimatePresence>
        {(state === 'waking' || state === 'down') && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-paper/95 backdrop-blur-sm grid place-items-center p-6"
            role="status" aria-live="polite"
          >
            <div className="text-center max-w-sm">
              <div className="relative h-24 overflow-hidden mb-4">
                <motion.div
                  className="absolute bottom-2"
                  initial={{ x: -90 }} animate={{ x: 380 }}
                  transition={{ duration: 3.2, repeat: Infinity, ease: 'linear' }}
                >
                  <AutoRickshaw size={72} />
                </motion.div>
                <div className="absolute bottom-1 inset-x-0 h-[2px] dashed-route" />
              </div>
              {state === 'waking' ? (
                <>
                  <h2 className="font-display text-2xl mb-2">Waking up the travel planner…</h2>
                  <p className="text-ink-soft">It naps when nobody's planning. This takes up to a minute, just once.</p>
                </>
              ) : (
                <>
                  <h2 className="font-display text-2xl mb-2">The planner isn't answering</h2>
                  <p className="text-ink-soft mb-4">It may still be starting up. Give it a few seconds and reload.</p>
                  <button className="underline font-bold" onClick={() => window.location.reload()}>Reload</button>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

import { Link } from 'react-router-dom'
import { Chai, Passport, Suitcase } from '../components/doodles'
import { Button, Note } from '../components/ui'

/* Group mode ships in Phase 2. Until then, explain what's coming and offer the solo planner. */
export default function Friends() {
  return (
    <main className="max-w-2xl mx-auto px-5 py-16 text-center">
      <div className="flex justify-center gap-3"><Suitcase size={64} /><Chai size={64} /><Passport size={64} /></div>
      <h1 className="font-display text-4xl mt-6">Group mode is on its way</h1>
      <p className="text-lg text-ink-soft mt-4">
        Soon you'll start a trip, drop one link in the group chat, and everyone answers a two-minute quiz.
        Budgets stay private, you vote on three options, and the plan is fair to the whole gang.
      </p>
      <Note className="mt-4">for now, plan it yourself and share the link</Note>
      <Link to="/plan"><Button size="lg" className="mt-8">Plan a trip</Button></Link>
    </main>
  )
}

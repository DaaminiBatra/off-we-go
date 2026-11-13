import { lazy, Suspense } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Footer, Header, WakeUpGate } from './components/Chrome'
import Landing from './pages/Landing'

const PlanPage = lazy(() => import('./pages/Plan'))
const TripPage = lazy(() => import('./pages/Trip'))
const Friends = lazy(() => import('./pages/Friends'))
const Group = lazy(() => import('./pages/Group'))
const GroupQuiz = lazy(() => import('./pages/GroupQuiz'))
const Results = lazy(() => import('./pages/Results'))

function NotFound() {
  return <main className="max-w-xl mx-auto px-5 py-24 text-center"><h1 className="font-display text-3xl">Wrong turn</h1><p className="text-ink-soft mt-2">This page doesn't exist. Head back home and start planning.</p></main>
}

export default function App() {
  return (
    <BrowserRouter>
      <WakeUpGate>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 bg-card px-3 py-2 rounded-lg z-50">Skip to content</a>
        <Header />
        <div id="main">
          <Suspense fallback={<div className="min-h-[60vh]" />}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/plan" element={<PlanPage />} />
              <Route path="/trip/:id" element={<TripPage />} />
              <Route path="/friends" element={<Friends />} />
              <Route path="/g/:id" element={<Group />} />
              <Route path="/g/:id/quiz" element={<GroupQuiz />} />
              <Route path="/results" element={<Results />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </div>
        <Footer />
      </WakeUpGate>
    </BrowserRouter>
  )
}

import { create } from 'zustand'
import type { Overrides, Plan, TripRequest } from './types'

export const emptyOverrides = (): Overrides => ({
  excluded: [], must_include: [], pinned: {}, day_orders: {}, meals_by_day: {}, swap_restaurants: {},
})

export const defaultRequest = (): TripRequest => ({
  country: 'IN',
  cities: [],
  start_date: null,
  season_month: (new Date().getMonth() + 1) % 12 + 1,
  days: 3,
  origin: 'delhi',
  budget_min: 8000,
  budget_max: 15000,
  currency: 'INR',
  travellers: 'friends',
  group_size: null,
  themes: {},
  avoid: [],
  niche: 0.4,
  pace: 'balanced',
  morning_person: false,
  food_pref: 'local',
  transport: 'cab',
  meals_default: ['lunch', 'dinner'],
  meal_tier: 'mid',
  stay_tier: 'mid',
  overrides: emptyOverrides(),
})

/* Wizard draft (persisted so a refresh doesn't lose answers) */
interface DraftState {
  draft: TripRequest
  step: number
  setDraft: (patch: Partial<TripRequest>) => void
  setStep: (s: number) => void
  reset: () => void
}

const KEY = 'offwego-draft-v1'
function loadDraft(): TripRequest {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...defaultRequest(), ...JSON.parse(raw), overrides: emptyOverrides() }
  } catch { /* storage can be unavailable */ }
  return defaultRequest()
}

export const useDraft = create<DraftState>((set) => ({
  draft: loadDraft(),
  step: 0,
  setDraft: (patch) => set((s) => {
    const draft = { ...s.draft, ...patch }
    try { localStorage.setItem(KEY, JSON.stringify(draft)) } catch { /* ignore */ }
    return { draft }
  }),
  setStep: (step) => set({ step }),
  reset: () => {
    try { localStorage.removeItem(KEY) } catch { /* ignore */ }
    set({ draft: defaultRequest(), step: 0 })
  },
}))

/* Current trip + undo history */
interface Snapshot { request: TripRequest; plan: Plan }
interface TripState {
  current: Snapshot | null
  history: Snapshot[]
  pending: boolean
  error: string | null
  load: (s: Snapshot) => void
  push: (s: Snapshot) => void
  optimistic: (plan: Plan) => void
  undo: () => Snapshot | null
  setPending: (p: boolean) => void
  setError: (e: string | null) => void
}

export const useTrip = create<TripState>((set, get) => ({
  current: null,
  history: [],
  pending: false,
  error: null,
  load: (s) => set({ current: s, history: [], error: null }),
  push: (s) => set((st) => ({ history: st.current ? [...st.history.slice(-19), st.current] : st.history, current: s })),
  optimistic: (plan) => set((st) => (st.current ? { current: { ...st.current, plan } } : {})),
  undo: () => {
    const h = get().history
    if (!h.length) return null
    const prev = h[h.length - 1]
    set({ current: prev, history: h.slice(0, -1) })
    return prev
  },
  setPending: (pending) => set({ pending }),
  setError: (error) => set({ error }),
}))

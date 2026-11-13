import { API_URL, ApiError } from './api'

export interface GroupAnswers {
  themes: Record<string, number>
  avoid: string[]
  pace: 'relaxed' | 'balanced' | 'packed'
  food_pref: 'veg' | 'jain' | 'nonveg' | 'local'
  meals: string[]
  morning_person: boolean
  niche: number
  budget_max: number | null
  dates: string[]
  done?: boolean
}

export interface GroupOption {
  id: string; flavour: string; title: string; emoji: string
  cities: { id: string; name: string; country: string; region: string; lat: number; lng: number }[]
  country: string; cost_pp_inr: number; fits_budget: boolean; group_match: number
  emphasis: string[]; votes: number; my_match: number | null
}

export interface GroupView {
  id: string; title: string; status: 'collecting' | 'voting' | 'locked'; days: number
  origin: string | null; scope: 'IN' | 'abroad' | 'any'
  window: { start: string; end: string }; deadline: string; deadline_passed: boolean
  organiser_name: string; is_organiser: boolean
  members: { id: string; name: string; answered: boolean; voted: boolean; is_me: boolean }[]
  me: { id: string; name: string; answers: Partial<GroupAnswers>; vote: string | null } | null
  options: GroupOption[]; options_stale: boolean; budget_note: string | null
  result: null | {
    option_id: string; title: string; emoji: string; reason: string; cities: string[]; trip_id: string
    dates: { start: string; end: string; everyone: boolean; missing: string[] }
    fairness: number; votes: number; voters: number
  }
}

/* Tokens live only in this browser: the member token proves "this is me",
   the organiser token unlocks generating options and locking the trip. */
interface Tokens { member?: string; organiser?: string }
const key = (id: string) => `offwego-group-${id}`
export function getTokens(id: string): Tokens {
  try { return JSON.parse(localStorage.getItem(key(id)) || '{}') } catch { return {} }
}
export function setTokens(id: string, t: Tokens) {
  try { localStorage.setItem(key(id), JSON.stringify({ ...getTokens(id), ...t })) } catch { /* private mode */ }
}

async function call<T>(path: string, init: RequestInit = {}, id?: string): Promise<T> {
  const t = id ? getTokens(id) : {}
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (t.member) headers['x-member-token'] = t.member
  if (t.organiser) headers['x-organiser-token'] = t.organiser
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> || {}) } })
  } catch {
    throw new ApiError(0, "Can't reach the planner. Check your connection and try again.")
  }
  if (!res.ok) {
    let msg = `Something went wrong (${res.status}).`
    try { const b = await res.json(); if (typeof b.detail === 'string') msg = b.detail } catch { /* not json */ }
    throw new ApiError(res.status, msg)
  }
  return res.json() as Promise<T>
}

export const groupApi = {
  create: (body: Record<string, unknown>) =>
    call<{ id: string; organiser_token: string; member_token: string }>('/api/groups', { method: 'POST', body: JSON.stringify(body) }),
  get: (id: string) => call<GroupView>(`/api/groups/${id}`, {}, id),
  join: (id: string, name: string) =>
    call<{ member_token: string; name: string }>(`/api/groups/${id}/members`, { method: 'POST', body: JSON.stringify({ name }) }),
  answer: (id: string, a: GroupAnswers) => call(`/api/groups/${id}/me`, { method: 'PUT', body: JSON.stringify(a) }, id),
  options: (id: string) => call(`/api/groups/${id}/options`, { method: 'POST' }, id),
  vote: (id: string, option_id: string) => call(`/api/groups/${id}/vote`, { method: 'POST', body: JSON.stringify({ option_id }) }, id),
  lock: (id: string) => call(`/api/groups/${id}/lock`, { method: 'POST' }, id),
  socketUrl: (id: string) => `${API_URL.replace(/^http/, 'ws')}/api/groups/${id}/ws`,
}

export function shareLink(id: string) {
  return `${window.location.origin}/g/${id}`
}

export function whatsappUrl(text: string) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}

/** Dates from start to end inclusive, as YYYY-MM-DD. */
export function windowDates(start: string, end: string): string[] {
  const out: string[] = []
  const d = new Date(start + 'T00:00:00')
  const last = new Date(end + 'T00:00:00')
  while (d <= last) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
    d.setDate(d.getDate() + 1)
  }
  return out
}

export function timeLeft(iso: string, now = Date.now()): string {
  const ms = new Date(iso).getTime() - now
  if (ms <= 0) return 'closed'
  const h = Math.floor(ms / 3_600_000)
  const d = Math.floor(h / 24)
  if (d >= 1) return `${d}d ${h % 24}h`
  const m = Math.floor((ms % 3_600_000) / 60_000)
  return h ? `${h}h ${m}m` : `${m}m`
}

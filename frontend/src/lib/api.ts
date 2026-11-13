import type { Meta, Plan, TripRequest } from './types'

export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || 'http://localhost:8000'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function call<T>(path: string, init?: RequestInit, timeoutMs = 90_000): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`${API_URL}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    })
    if (!res.ok) {
      let msg = `Something went wrong (${res.status}).`
      try {
        const body = await res.json()
        if (typeof body.detail === 'string') msg = body.detail
        else if (Array.isArray(body.detail)) msg = 'Some trip details look off - check the highlighted steps.'
      } catch { /* not json */ }
      throw new ApiError(res.status, msg)
    }
    return (await res.json()) as T
  } catch (e) {
    if (e instanceof ApiError) throw e
    if ((e as Error).name === 'AbortError') throw new ApiError(0, 'The planner took too long to answer. Try again in a moment.')
    throw new ApiError(0, "Can't reach the planner. Check your connection and try again.")
  } finally {
    clearTimeout(timer)
  }
}

export const api = {
  health: () => call<{ ok: boolean; mode: string }>('/api/health', undefined, 75_000),
  meta: () => call<Meta>('/api/meta'),
  suggestRoute: (body: { country: string; days: number; themes: Record<string, number>; origin: string | null }) =>
    call<{ cities: { id: string; name: string; region: string; demo: boolean; why: string }[] }>(
      '/api/suggest-route', { method: 'POST', body: JSON.stringify(body) }),
  createTrip: (req: TripRequest) => call<Plan>('/api/trips', { method: 'POST', body: JSON.stringify(req) }),
  updateTrip: (id: string, req: TripRequest) =>
    call<Plan>(`/api/trips/${id}`, { method: 'PUT', body: JSON.stringify(req) }),
  getTrip: (id: string) => call<{ request: TripRequest; plan: Plan }>(`/api/trips/${id}`),
  vibe: (images: { mime: string; data: string }[]) =>
    call<{ themes: Record<string, number>; summary: string }>('/api/vibe', { method: 'POST', body: JSON.stringify({ images }) }),
  whatsOn: (cityId: string, start: string, end: string) =>
    call<{ events: { name: string; when: string; what: string; source: string }[] }>(
      `/api/whats-on?city_id=${encodeURIComponent(cityId)}&start=${start}&end=${end}`),
  story: (id: string) => call<{ title: string; story: string; source: string }>(`/api/trips/${id}/story`, { method: 'POST' }),
  chat: (id: string, messages: { role: 'user' | 'assistant'; text: string }[]) =>
    call<{ reply: string; changed: boolean; plan: Plan | null; request: TripRequest | null; tools_used: string[] }>(
      `/api/trips/${id}/chat`, { method: 'POST', body: JSON.stringify({ messages }) }),
  cityPlaces: (cityId: string) =>
    call<{ places: { id: string; name: string; category: string; blurb: string; wiki: string | null; duration: number; cost: number; indoor: boolean }[] }>(
      `/api/cities/${cityId}/places`),
}

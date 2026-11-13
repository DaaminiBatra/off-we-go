export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'cafe'
export type Pace = 'relaxed' | 'balanced' | 'packed'
export type Tier = 'budget' | 'mid' | 'nice'

export interface LiveState { now: string; late?: number; tired?: boolean; rain?: boolean; done?: { id: string; start: number; end: number }[] }

export interface Overrides {
  excluded: string[]
  must_include: string[]
  pinned: Record<number, string[]>
  day_orders: Record<number, string[]>
  meals_by_day: Record<number, Meal[]>
  swap_restaurants: Record<string, string>
  live?: Record<number, LiveState>
}

export interface TripRequest {
  country: string
  cities: string[]
  start_date: string | null
  season_month: number | null
  days: number
  origin: string | null
  budget_min: number
  budget_max: number
  currency: string
  travellers: 'solo' | 'couple' | 'friends' | 'family_kids' | 'family_elders'
  group_size: number | null
  themes: Record<string, number>
  avoid: string[]
  niche: number
  pace: Pace
  morning_person: boolean
  food_pref: 'veg' | 'jain' | 'nonveg' | 'local'
  transport: 'walking' | 'public' | 'cab' | 'car'
  meals_default: Meal[]
  meal_tier: Tier
  stay_tier: Tier
  overrides: Overrides
}

export interface PublicPlace {
  id: string; name: string; lat: number; lng: number; category: string; blurb: string
  wiki: string | null; cost: number; currency: string; duration: number; indoor: boolean
  effort: number; score: number; themes: string[]; hours: string | null
  hours_verified: boolean; maps_url: string; matches: string[]
}

export interface Restaurant {
  id: string; name: string; lat: number; lng: number; cuisine: string; veg: string; tier: Tier
  cost: number; cost_estimated: boolean; currency: string; blurb: string; maps_url: string; generic?: boolean
}

export type DayItem =
  | { type: 'travel'; mode: string; minutes: number; km: number; start: string; estimate: boolean; cost: number }
  | { type: 'place'; start: string; end: string; start_min: number; place: PublicPlace; why: string[]; warnings: string[]; alternatives?: PublicPlace[]; done?: boolean }
  | { type: 'meal'; meal: Meal; label: string; start: string; end: string; start_min: number; restaurant: Restaurant; warnings: string[] }

export interface Leg {
  mode: string; icon: string; km: number; minutes: number; cost_inr: number; estimate: boolean
  from: string; to: string; depart_local?: string; arrive_local?: string; day?: number
}

export interface Day {
  day: number; date: string; weekday: string; city: string; city_id: string; currency: string; tz: string
  weather: { tmax: number; rain_chance: number; condition: string; source: string }
  sunrise: string; sunset: string; start: string; end: string; frozen: boolean
  meals: Meal[]; missed_meals: Meal[]; arrival: Leg | null; departure: Leg | null
  items: DayItem[]; hotel: { lat: number; lng: number }
  geometry: [number, number][] | null; route_estimated: boolean; maps_route_urls: string[]
  spend_local: Record<string, number>; spend_home: Record<string, number>; why: string[]
  unplaced: { id: string; name: string; reason: string }[]
  surprise?: { place: PublicPlace; reason: string } | null
  plan_b?: { kind: string; note: string; items: { start: string; end: string; type: string; id: string; name: string; meal: string | null }[] } | null
}

export interface Plan {
  id: string; status: 'ok' | 'budget_too_low' | 'over_budget'; title: string
  dates: { start: string; end: string; flexible: boolean }
  travellers: string; group_size: number; home_currency: string; local_currencies: string[]
  fx: { source: string; rates: Record<string, number> }
  cities: { id: string; name: string; country: string; lat: number; lng: number; days: number; nights: number; source: string }[]
  origin: { name: string; lat: number; lng: number } | null
  legs: Leg[]; days: Day[]
  budget: {
    currency: string; min: number; max: number; per_person: Record<string, number>; total: number
    nights: number; stay_tier: Tier; notes: string[]; per_day_flexible: number
  }
  left_out: { place: PublicPlace; city: string; reason: string }[]
  summary: string[]
}

export interface Meta {
  live: boolean
  themes: Record<string, string>
  avoid: Record<string, string>
  origins: { id: string; name: string }[]
  countries: {
    code: string; name: string; flag: string; currency: string
    regions: { name: string; cities: { id: string; name: string; lat: number; lng: number; demo: boolean; available: boolean }[] }[]
  }[]
  currencies: string[]
}

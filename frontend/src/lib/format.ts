const SYMBOL: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', THB: '฿', JPY: '¥', AED: 'AED ', IDR: 'Rp ', VND: '₫' }

export function money(amount: number, currency: string): string {
  const sym = SYMBOL[currency] ?? `${currency} `
  const locale = currency === 'INR' ? 'en-IN' : 'en-US'
  return `${sym}${Math.round(amount).toLocaleString(locale)}`
}

export function convert(amount: number, rate: number | undefined): number {
  return rate ? amount / rate : amount
}

export function duration(mins: number): string {
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (!h) return `${m} min`
  return m ? `${h}h ${m}m` : `${h}h`
}

export function prettyDate(iso: string): string {
  const d = new Date(iso + 'T00:00:00')
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

export const MODE_LABEL: Record<string, string> = {
  walking: 'Walk', public: 'Bus / metro', cab: 'Cab', car: 'Drive', flight: 'Flight', train: 'Train', bus: 'Bus',
}
export const MODE_EMOJI: Record<string, string> = {
  walking: '🚶', public: '🚇', cab: '🚕', car: '🚗', flight: '✈️', train: '🚆', bus: '🚌',
}

export const WEATHER: Record<string, { emoji: string; label: string }> = {
  clear: { emoji: '☀️', label: 'Sunny' },
  cool: { emoji: '🌤️', label: 'Cool' },
  cold: { emoji: '🧣', label: 'Cold' },
  heat: { emoji: '🥵', label: 'Very hot' },
  rain: { emoji: '🌧️', label: 'Rain likely' },
}

/** Day colours for map + timeline (paired with day numbers, never colour alone). */
export const DAY_COLORS = ['#ffb31f', '#1e9c8f', '#ff7a8a', '#7a8cff', '#8bc34a', '#c48bff', '#ff9f5a']
export const dayColor = (i: number) => DAY_COLORS[i % DAY_COLORS.length]

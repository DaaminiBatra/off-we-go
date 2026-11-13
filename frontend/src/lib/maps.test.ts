import { describe, expect, it } from 'vitest'
import { curve, routeUrls } from './maps'
import { convert, duration, money } from './format'

describe('Google Maps links', () => {
  it('needs at least two stops', () => {
    expect(routeUrls([[1, 2]], 'cab')).toEqual([])
  })
  it('splits long days into chained links that share endpoints', () => {
    const pts = Array.from({ length: 20 }, (_, i) => [10 + i / 100, 70] as [number, number])
    const urls = routeUrls(pts, 'public')
    expect(urls).toHaveLength(3)
    expect(urls[0]).toContain('travelmode=transit')
    const dest = new URL(urls[0]).searchParams.get('destination')
    const origin = new URL(urls[1]).searchParams.get('origin')
    expect(dest).toBe(origin)
  })
})

describe('formatting', () => {
  it('formats money with Indian grouping for INR', () => {
    expect(money(125000, 'INR')).toBe('₹1,25,000')
    expect(money(1500, 'THB')).toBe('฿1,500')
  })
  it('formats durations', () => {
    expect(duration(45)).toBe('45 min')
    expect(duration(150)).toBe('2h 30m')
    expect(duration(120)).toBe('2h')
  })
  it('converts with a rate', () => {
    expect(convert(400, 0.4)).toBe(1000)
  })
  it('curves start and end at the given points', () => {
    const c = curve([0, 0], [1, 1])
    expect(c[0]).toEqual([0, 0])
    expect(c[c.length - 1]).toEqual([1, 1])
  })
})

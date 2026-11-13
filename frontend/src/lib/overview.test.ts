import { describe, expect, it } from 'vitest'
import { splitTitle } from '../components/trip/OverviewArt'
import { stopIndices } from '../components/trip/DayMap'
import cityPlan from '../test/plan-city.json'
import multiPlan from '../test/plan-multi.json'
import { clock12, collect, hm, layout, overlap, placeBox, project, separate } from './overview'
import type { Plan } from './types'

const multi = multiPlan as unknown as Plan
const city = cityPlan as unknown as Plan

describe('trip overview layout', () => {
  it('uses cities for multi-city trips and stops for single-city ones', () => {
    expect(collect(multi).mode).toBe('trip')
    expect(collect(city).mode).toBe('stops')
    const { nodes } = collect(multi)
    expect(nodes.map((n) => n.name)).toEqual(['New Delhi', 'Rishikesh', 'Mussoorie', 'Jaipur']) // home only once
  })

  it('labels each leg with day, departure time, destination and duration', () => {
    const labels = collect(multi).edges.map((e) => e.label)
    expect(labels[0]).toBe('Day 1 · 7:30 AM → Rishikesh · 5h 48m')
    expect(labels.at(-1)).toMatch(/^Day 6 · 6:30 PM → New Delhi · /)
  })

  it('keeps every node and label inside the frame and labels off each other', () => {
    for (const plan of [multi, city]) {
      for (const [w, h] of [[900, 460], [420, 525]]) {
        const ov = layout(plan, { width: w, height: h, compact: w < 560 })
        for (const n of ov.nodes) {
          expect(n.x).toBeGreaterThanOrEqual(0); expect(n.x).toBeLessThanOrEqual(w)
          expect(n.y).toBeGreaterThanOrEqual(0); expect(n.y).toBeLessThanOrEqual(h)
        }
        if (plan === multi) {
          const boxes = [...ov.nodes.map((n) => n.label), ...ov.edges.map((e) => e.labelBox)]
          for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(overlap(boxes[i], boxes[j])).toBe(0)
        }
      }
    }
  })

  it('bends a return trip to the other side so the two routes never overlap', () => {
    const p = structuredClone(multi)
    p.cities = p.cities.slice(0, 1)
    p.legs = p.legs.slice(0, 1).concat([{ ...p.legs[0], from: 'Rishikesh', to: 'New Delhi', day: 1 }])
    const ov = layout(p, { width: 800, height: 400 })
    const [go, back] = ov.edges
    const side = (e: typeof go) => {
      const mx = (e.a.x + e.b.x) / 2; const my = (e.a.y + e.b.y) / 2
      return Math.sign((go.b.x - go.a.x) * (e.ctrl.y - my) - (go.b.y - go.a.y) * (e.ctrl.x - mx))
    }
    expect(side(go)).not.toBe(side(back))
  })

  it('projects, separates and places boxes sensibly', () => {
    const pts = project([{ lat: 0, lng: 0 }, { lat: 0, lng: 0 }], { x: 0, y: 0, w: 100, h: 100 })
    expect(pts[0]).toEqual(pts[1]) // identical points stay together...
    const sep = separate(pts, 30, { x: 0, y: 0, w: 100, h: 100 })
    expect(Math.hypot(sep[0].x - sep[1].x, sep[0].y - sep[1].y)).toBeGreaterThanOrEqual(29) // ...until separated
    const taken = [{ x: 0, y: 0, w: 50, h: 50 }]
    expect(placeBox([{ x: 10, y: 10, w: 10, h: 10 }, { x: 60, y: 60, w: 10, h: 10 }], taken, { x: 0, y: 0, w: 100, h: 100 })).toBe(1)
  })

  it('formats times and durations', () => {
    expect(clock12('Thu 10 Dec, 07:30')).toBe('7:30 AM')
    expect(clock12('18:05')).toBe('6:05 PM')
    expect(clock12('00:10')).toBe('12:10 AM')
    expect(hm(135)).toBe('2h 15m'); expect(hm(45)).toBe('45m'); expect(hm(120)).toBe('2h')
  })

  it('splits long poster titles and keeps arrows at line ends', () => {
    expect(splitTitle('3 days in Bangkok')).toEqual(['3 days in Bangkok'])
    const [a, b] = splitTitle('6 days in Rishikesh → Mussoorie → Jaipur')
    expect(a.endsWith('→')).toBe(true)
    expect(b.startsWith('→')).toBe(false)
  })
})

describe('play my day', () => {
  it('finds each stop along the route in order', () => {
    const line: [number, number][] = [[0, 0], [1, 0], [2, 0], [3, 0], [2, 0], [1, 0]]
    // stop B sits at x=1 but should match the later visit (index 5) after reaching x=3
    expect(stopIndices(line, [{ lat: 0, lng: 0 }, { lat: 0, lng: 3 }, { lat: 0, lng: 1 }])).toEqual([0, 3, 5])
  })
})

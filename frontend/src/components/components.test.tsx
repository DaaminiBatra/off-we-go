import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import Results from '../pages/Results'
import multiPlan from '../test/plan-multi.json'
import type { Plan } from '../lib/types'
import { Poster } from './trip/OverviewArt'

const plan = multiPlan as unknown as Plan

describe('Poster', () => {
  it.each(['watercolour', 'sketch', 'postcard'] as const)('%s poster has title, legend, transport key and attribution', (style) => {
    const { container } = render(<Poster plan={plan} style={style} />)
    const text = container.textContent ?? ''
    expect(text).toContain('Mussoorie')
    expect(text).toContain('Day by day')
    expect(text).toContain('Getting around')
    expect(text).toContain('© OpenStreetMap contributors')
    expect(container.querySelectorAll('path[marker-end]').length).toBeGreaterThanOrEqual(plan.legs.length)
  })
})

describe('Results page', () => {
  it('shows both planners and a table view', async () => {
    const summary = (any: number) => ({ n: 2, any, any_core: any, rates: { closed: any, travel: 0, budget: 0, overpacked: 0, diet: 0, invented: 0, repeat: 0, avoid: 0 },
      violations_per_trip: any * 3, pref_satisfaction: 0.7, mean_match: 0.4, places_per_day: 3 })
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({
      generated_at: '2026-11-14T00:00:00+00:00', model: 'test-model', n_cases: 2, n_paired: 2, llm_failures: 0,
      categories: ['closed', 'travel', 'budget', 'overpacked', 'diet', 'invented', 'repeat', 'avoid'], core: ['closed', 'travel', 'budget', 'overpacked'],
      offwego: summary(0), llm: summary(0.5), examples: [{ trip: 'T01', cities: ['Jaipur'], category: 'closed', message: 'Fort at 18:00, closes 17:00' }], cases: [],
    }) })))
    render(<MemoryRouter><Results /></MemoryRouter>)
    expect((await screen.findAllByText('50%')).length).toBeGreaterThan(0)
    expect(screen.getByText('Does it actually plan better than asking a chatbot?')).toBeTruthy()
    expect(screen.getByText('Fort at 18:00, closes 17:00')).toBeTruthy()
    expect(screen.getByText('Show as a table')).toBeTruthy()
  })
})

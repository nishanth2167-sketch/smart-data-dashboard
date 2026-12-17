// @vitest-environment jsdom
// On screen, a quarter chart with one group left is replaced, not shown empty.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { AutoCharts } from '../src/components/AutoCharts'
import { cleanTable, type Cell } from '../src/data/cleaning'
import { quarterName } from '../src/data/periods'
import { planDashboard } from '../src/data/planner'

// ECharts needs a real canvas, which jsdom does not have.
vi.mock('echarts/core', () => ({ use() {}, init: () => ({ setOption() {}, resize() {}, dispose() {} }) }))
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }

afterEach(cleanup)

const rows: Cell[][] = []
for (let t = Date.UTC(2024, 3, 1); t <= Date.UTC(2025, 2, 31); t += 2 * 86_400_000) {
  const day = new Date(t).toISOString().slice(0, 10)
  const n = rows.length
  rows.push([day, quarterName(day), ['North', 'South', 'East'][n % 3], 100 + (n % 7) * 10, 40 + (n % 5) * 9])
}
const dataset = cleanTable({ matrix: [['Date', 'Fiscal Quarter', 'Region', 'Revenue', 'Cost'], ...rows] }, 'fy.csv')
const plan = planDashboard(dataset)
const titles = (from?: string, to?: string) => {
  render(<AutoCharts dataset={dataset} plan={plan} filter={{ date: 'Date', from, to }} onChips={() => {}} onClear={() => {}} />)
  const out = [...document.querySelectorAll('.chart-card h3')].map((h) => h.textContent!)
  const empty = document.querySelectorAll('.ac-empty').length
  cleanup()
  return { out, empty }
}

describe('the main row for a one-day range', () => {
  it('swaps the quarter chart for another one', () => {
    const all = titles()
    const quarter = all.out.findIndex((t) => t.includes('Fiscal Quarter'))
    expect(quarter).toBeGreaterThanOrEqual(0)
    const day = titles('2024-12-01', '2024-12-01').out
    expect(day).toHaveLength(all.out.length)
    expect(day.some((t) => /Quarter|by Day/.test(t))).toBe(false)
    expect(new Set(day).size).toBe(day.length)
  })
})

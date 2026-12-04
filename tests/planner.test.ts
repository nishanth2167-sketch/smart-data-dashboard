import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cleanTable, type Cell } from '../src/data/cleaning'
import { planDashboard, refreshChart, type ChartSpec, type DashboardPlan } from '../src/data/planner'
import { tableFromText } from '../src/data/reader'

const fromCsv = (text: string) => cleanTable(tableFromText(text), 'test.csv')
const fromRows = (header: string[], rows: Cell[][]) => cleanTable({ matrix: [header, ...rows] }, 'gen.csv')
const chartsOf = (p: DashboardPlan) => p.sections.flatMap((s) => s.charts)
const byKind = (p: DashboardPlan, kind: ChartSpec['kind']) => chartsOf(p).filter((c) => c.kind === kind)

describe('planDashboard on messy_sales.csv', () => {
  const data = fromCsv(readFileSync('demo-datasets/messy_sales.csv', 'utf8'))
  const plan = planDashboard(data)
  const charts = chartsOf(plan)
  const role = (name: string) => plan.roles.find((r) => r.name === name)?.role

  it('gives each column a role', () => {
    expect(role('Order ID')).toBe('ignored')
    expect(role('Order Date')).toBe('time')
    expect(role('Region')).toBe('dimension')
    expect(role('Amount')).toBe('measure')
    expect(role('Repeat Customer')).toBe('flag')
  })

  it('builds 4 KPI cards with a change against the previous whole month', () => {
    expect(plan.kpis).toHaveLength(4)
    expect(plan.kpis.find((k) => k.label === 'Total Amount')).toMatchObject({
      format: 'money', currency: '₹', changeLabel: 'vs 2024-11',
    })
  })

  it('returns 12 to 16 charts in sections, each with an insight and a reason', () => {
    expect(charts.length).toBeGreaterThanOrEqual(12)
    expect(charts.length).toBeLessThanOrEqual(16)
    const order = ['Performance', 'Composition', 'Relationships', 'Distribution and quality']
    const names = plan.sections.map((s) => s.name)
    expect(names).toEqual(order.filter((n) => names.includes(n)))
    for (const c of charts) {
      expect(c.insight.length).toBeGreaterThan(10)
      expect(c.why.length).toBeGreaterThan(10)
    }
  })

  it('never uses a column that is missing or set aside', () => {
    const usable = new Set(plan.roles.filter((r) => r.role !== 'ignored').map((r) => r.name))
    for (const c of charts) {
      if (c.kind === 'completeness') continue
      for (const name of [c.date, ...c.measures.map((m) => m.name), ...c.dims]) {
        if (name) expect(usable.has(name)).toBe(true)
      }
    }
    // One year, no cost and no target column: these templates must not appear.
    expect(byKind(plan, 'multiXAxisLine')).toHaveLength(0)
    expect(byKind(plan, 'waterfall')).toHaveLength(0)
    expect(byKind(plan, 'halfDoughnut')).toHaveLength(0)
  })

  it('draws monthly candles with a 3-month moving average', () => {
    const [candle] = byKind(plan, 'candlestick')
    expect(candle.period).toBe('month')
    expect(candle.series.map((s) => s.name)).toEqual(['Open', 'Close', 'Low', 'High', '3-month average'])
    const [open, close, low, high, avg] = candle.series.map((s) => s.values as number[])
    candle.labels.forEach((_, i) => {
      expect(low[i]).toBeLessThanOrEqual(Math.min(open[i], close[i]))
      expect(high[i]).toBeGreaterThanOrEqual(Math.max(open[i], close[i]))
    })
    expect(avg.slice(0, 2)).toEqual([null, null])
    expect(avg[2]).toBeCloseTo((close[0] + close[1] + close[2]) / 3)
  })

  it('reports missing Amount values', () => {
    const [gaps] = byKind(plan, 'completeness')
    expect(gaps.labels[0]).toBe('Amount')
    expect(gaps.insight).toMatch(/^Amount is missing in \d+(\.\d)?% of rows/)
  })

  it('is deterministic', () => {
    expect(JSON.stringify(planDashboard(data))).toBe(JSON.stringify(plan))
  })

  it('rebuilds a chart for filtered rows', () => {
    const chart = charts.find((c) => c.kind === 'doughnut' || c.kind === 'stackedLine')!
    const north = data.rows.filter((r) => r['Region'] === 'North')
    const again = refreshChart(chart, north)
    expect(again?.id).toBe(chart.id)
    expect(again?.series).not.toEqual(chart.series)
  })
})

describe('planDashboard without a date column', () => {
  // A small P&L by department. Profit = Revenue - Cost - Tax.
  const rows = Array.from({ length: 40 }, (_, i) => {
    const revenue = 1000 + ((i * 37) % 23) * 100
    const cost = 400 + ((i * 11) % 17) * 30
    const tax = Math.round(revenue * 0.1)
    return [['Sales', 'HR', 'IT', 'Ops'][i % 4], ['North', 'South', 'East'][i % 3], revenue, cost, tax, revenue - cost - tax, revenue + 300]
  })
  const plan = planDashboard(fromRows(['Department', 'Region', 'Revenue', 'Cost', 'Tax', 'Profit', 'Budget'], rows))
  const sum = (col: number) => rows.reduce((s, r) => s + (r[col] as number), 0)

  it('shows no time charts', () => {
    expect(chartsOf(plan).some((c) => c.date)).toBe(false)
  })

  it('walks Revenue down to Profit', () => {
    const [w] = byKind(plan, 'waterfall')
    expect(w.labels).toEqual(['Revenue', 'Cost', 'Tax', 'Profit'])
    expect(w.series[0].values).toEqual([sum(2), -sum(3), -sum(4), sum(5)])
    expect(w.insight).toMatch(/^Cost and Tax take \d+% of Revenue, leaving \d+% as Profit\.$/)
  })

  it('compares Revenue with its Budget', () => {
    const [g] = byKind(plan, 'halfDoughnut')
    expect(g.measures.map((m) => m.name)).toEqual(['Revenue', 'Budget'])
    expect(g.insight).toMatch(/^Revenue reached \d+% of Budget/)
  })
})

describe('planDashboard over time', () => {
  it('compares this year with last year month by month', () => {
    const rows = Array.from({ length: 365 }, (_, i) => {
      const day = new Date(Date.UTC(2023, 0, 1) + i * 2 * 86_400_000).toISOString().slice(0, 10)
      return [day, ['A', 'B', 'C'][i % 3], (day.startsWith('2024') ? 120 : 100) + (i % 5)]
    })
    const plan = planDashboard(fromRows(['Date', 'Team', 'Sales'], rows))
    const [line] = byKind(plan, 'multiXAxisLine')
    expect(line.labels[0]).toBe('Jan')
    expect(line.series.map((s) => s.name)).toEqual(['2023', '2024'])
    expect(line.insight).toMatch(/total Sales in 2024 is \d+% above 2023\.$/)
  })

  it('flags a partly covered last month and leaves it out of the KPI change', () => {
    const rows = Array.from({ length: 44 }, (_, i) =>
      [new Date(Date.UTC(2024, 0, 1) + i * 3 * 86_400_000).toISOString().slice(0, 10), 100 + i * 5])
    // Last row is 2024-05-09: May is barely covered.
    const plan = planDashboard(fromRows(['Date', 'Sales'], rows))
    const [candle] = byKind(plan, 'candlestick')
    expect(candle.note).toBe('2024-05 is only partly covered by the data.')
    expect(plan.kpis.find((k) => k.label === 'Total Sales')?.changeLabel).toBe('vs 2024-03')
  })
})

describe('planDashboard edge cases', () => {
  it('sets calculated columns aside with a note', () => {
    const rows = Array.from({ length: 30 }, (_, i) => [['N', 'S', 'E'][i % 3], 100 + ((i * 37) % 50), 60 + ((i * 37) % 50) * 0.6, (i * 13) % 40])
    const plan = planDashboard(fromRows(['Region', 'Amount', 'Cost', 'Rating'], rows))
    expect(plan.notes).toContain('Cost moves in lockstep with Amount, so it is probably calculated from it.')
    expect(chartsOf(plan).some((c) => c.measures[0]?.name === 'Cost')).toBe(false)
  })

  it('folds long lists into "Other" and skips near-unique labels', () => {
    const rows = Array.from({ length: 200 }, (_, i) =>
      [`Product ${i % 40}`, `Customer ${i}`, ['North', 'South', 'East', 'West'][i % 4], (i * 37) % 500 + 10])
    const plan = planDashboard(fromRows(['Product', 'Customer', 'Region', 'Sales'], rows))
    expect(plan.roles.find((r) => r.name === 'Customer')?.role).toBe('ignored')
    const pie = byKind(plan, 'doughnut').find((c) => c.dims[0] === 'Product')!
    expect(pie.labels).toHaveLength(6)
    expect(pie.labels[5]).toBe('Other')
    const slices = pie.series[0].values as number[]
    expect(slices.reduce((s, v) => s + v, 0)).toBe(rows.reduce((s, r) => s + (r[3] as number), 0))
  })

  it('falls back to record counts when there are no measures', () => {
    const plan = planDashboard(fromCsv('Name,Team\nA,Red\nB,Red\nC,Blue\nD,Red'))
    expect(plan.kpis).toHaveLength(1)
    expect(byKind(plan, 'doughnut')[0].insight).toBe('Red makes up 75% of records.')
  })
})

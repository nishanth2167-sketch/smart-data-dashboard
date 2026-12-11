// A chart grouped by a quarter column follows the length of the selected dates.
import { describe, expect, it } from 'vitest'
import { cleanTable, type Cell } from '../src/data/cleaning'
import { monthsOf, quarterName, setFyStartMonth } from '../src/data/periods'
import { filterRows, planDashboard, refreshChart, type ChartSpec } from '../src/data/planner'

// One row every other day for two financial years, Apr 2023 to Mar 2025.
const rows: Cell[][] = []
for (let t = Date.UTC(2023, 3, 1); t <= Date.UTC(2025, 2, 31); t += 2 * 86_400_000) {
  const day = new Date(t).toISOString().slice(0, 10)
  const n = rows.length
  rows.push([day, quarterName(day), ['North', 'South', 'East'][n % 3], 100 + (n % 7) * 10, 40 + (n % 5) * 9])
}
const data = cleanTable({ matrix: [['Date', 'Fiscal Quarter', 'Region', 'Revenue', 'Cost'], ...rows] }, 'fy.csv')
const plan = planDashboard(data)

const base = { id: 'x', section: 'Performance', score: 80, title: '', insight: '', format: 'number', labels: [], series: [], dims: ['Fiscal Quarter'] } as const
const revenue = { name: 'Revenue', agg: 'sum', format: 'number' } as const
const compare: ChartSpec = { ...base, kind: 'multiBar', date: 'Date', period: 'month', measures: [revenue], dims: ['Fiscal Quarter'], labels: [], series: [] }
const pair: ChartSpec = { ...compare, date: undefined, period: undefined, measures: [revenue, { name: 'Cost', agg: 'sum', format: 'number' }] }

const over = (spec: ChartSpec, from: string, to: string) => {
  const filter = { date: 'Date', from, to }
  return refreshChart(spec, filterRows(data.rows, filter), { all: data.rows, filter })
}

describe('a quarter chart over the selected dates', () => {
  it('names fiscal quarters from April', () => {
    expect(quarterName('2024-04-01')).toBe('Q1 FY25')
    expect(quarterName(`${monthsOf(2024, 'fy')[11]}-31`)).toBe('Q4 FY25')
  })

  it('groups one month by week, against the month before', () => {
    const c = over(compare, '2024-12-01', '2024-12-31')!
    expect(c.by).toBe('Week')
    expect(c.title).toBe('Total Revenue by Week: Dec 2024 vs Nov 2024')
    expect(c.labels).toEqual(['1 Dec', '8 Dec', '15 Dec', '22 Dec', '29 Dec'])
    expect(c.series.map((s) => s.name)).toEqual(['Nov 2024', 'Dec 2024'])
    expect(c.insight).toMatch(/week of \d+ Dec|week in Nov 2024/i)
    expect(over(pair, '2024-12-01', '2024-12-31')!.title).toBe('Revenue and Cost by Week: Dec 2024')
    // 29–31 March has no counterpart in February: no bar, not a zero.
    expect(over(compare, '2025-03-01', '2025-03-31')!.series[0].values.at(-1)).toBeNull()
  })

  it('groups under a fortnight by day', () => {
    const c = over(compare, '2024-12-01', '2024-12-10')!
    expect(c.by).toBe('Day')
    expect(c.labels).toEqual(['1 Dec', '3 Dec', '5 Dec', '7 Dec', '9 Dec']) // a row every other day

  })

  it('groups six months by month, oldest first', () => {
    const c = over(compare, '2024-04-01', '2024-09-30')!
    expect(c.by).toBe('Month')
    expect(c.labels).toEqual(['Apr 2024', 'May 2024', 'Jun 2024', 'Jul 2024', 'Aug 2024', 'Sep 2024'])
    expect(c.title).toBe('Total Revenue by Month: Apr 2024 – Sep 2024 vs Oct 2023 – Mar 2024')
  })

  it('keeps fiscal quarters for a financial year, against the one before', () => {
    const c = over(compare, '2024-04-01', '2025-03-31')!
    expect(c.by).toBeUndefined()
    expect(c.labels).toEqual(['Q1 FY25', 'Q2 FY25', 'Q3 FY25', 'Q4 FY25'])
    expect(c.title).toBe('Total Revenue by Fiscal Quarter: FY25 vs FY24')
    expect(c.series.map((s) => s.name)).toEqual(['FY24', 'FY25'])
    // The first year has nothing before it, so no earlier bars.
    expect(over(compare, '2023-04-01', '2024-03-31')!.series).toHaveLength(1)
  })

  it('groups a July-to-June year into its own four quarters', () => {
    setFyStartMonth(7)
    try {
      const c = over(compare, '2023-07-01', '2024-06-30')!
      expect(c.labels).toEqual(['Q1 FY24', 'Q2 FY24', 'Q3 FY24', 'Q4 FY24'])
      expect(c.title).toBe('Total Revenue by Fiscal Quarter: FY24') // the data starts in Apr 2023, so no FY23 to compare
    } finally {
      setFyStartMonth(4)
    }
  })

  it('draws nothing when only one group is left', () => {
    expect(over(compare, '2024-12-02', '2024-12-02')).toBeNull()
    expect(over(pair, '2024-12-02', '2024-12-02')).toBeNull()
    // A heatmap or doughnut by quarter has nothing to show inside one month.
    expect(over({ ...pair, kind: 'doughnut', measures: [revenue] }, '2024-12-01', '2024-12-31')).toBeNull()
  })

  it('never plans a period comparison with quarters the periods do not touch', () => {
    const charts = [...plan.featured, ...plan.sections.flatMap((s) => s.charts)]
    for (const c of charts.filter((c) => c.kind === 'multiBar' && c.date && c.dims[0] === 'Fiscal Quarter')) {
      expect(c.labels.some((l) => l.startsWith('Q'))).toBe(false)
    }
  })
})

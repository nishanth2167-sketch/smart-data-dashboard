import { describe, expect, it } from 'vitest'
import { cleanTable, type Cell } from '../src/data/cleaning'
import { planDashboard, type ChartSpec } from '../src/data/planner'
import { tableFromText } from '../src/data/reader'

// Cost is 60% of Amount: a calculated column. Price and Discount move on their own.
const csv = `Order ID,Order Date,Region,Amount,Cost,Discount,Price,Year
1001,05/01/2024,North,"₹1,000",600,10%,50,2024
1002,20/01/2024,North,"₹2,000",1200,25%,95,2024
1003,10/02/2024,South,"₹1,500",900,8%,55,2024
1004,25/02/2024,South,"₹2,500",1500,5%,40,2024
1005,12/03/2024,East,"₹3,000",1800,18%,80,2024
1006,28/03/2024,North,"₹3,500",2100,12%,60,2024
1007,15/04/2024,East,"₹4,000",2400,30%,100,2024
1008,30/04/2024,North,"₹4,500",2700,15%,45,2024
1009,15/05/2024,South,"₹5,000",3000,20%,90,2024
1010,30/05/2024,North,"₹6,000",3600,22%,70,2024`

const series = (c: ChartSpec | undefined) => {
  if (!c || c.kind === 'scatter') throw new Error('expected a series chart')
  return c
}

const fromRows = (header: string[], rows: Cell[][]) =>
  planDashboard(cleanTable({ matrix: [header, ...rows] }, 'gen.csv'))

describe('planDashboard', () => {
  const plan = planDashboard(cleanTable(tableFromText(csv), 'sales.csv'))
  const chart = (id: string) => plan.charts.find((c) => c.id === id)

  it('builds KPIs: records, summed money, averaged rates and prices', () => {
    const kpi = (label: string) => plan.kpis.find((k) => k.label === label)
    expect(kpi('Records')?.value).toBe(10)
    expect(kpi('Total Amount')).toMatchObject({ value: 33000, format: 'money', currency: '₹' })
    expect(kpi('Total Cost')?.value).toBe(19800)
    expect(kpi('Average Price')?.value).toBe(68.5)
    expect(kpi('Average Discount')?.format).toBe('percent')
  })

  it('never treats IDs or years as measures', () => {
    expect(plan.kpis.map((k) => k.label).join(' ')).not.toMatch(/Order ID|Year/)
  })

  it('ranks a monthly trend of the main measure first', () => {
    const line = series(plan.charts[0])
    expect(line).toMatchObject({ kind: 'line', y: 'Amount', agg: 'sum', note: undefined })
    expect(line.data.map((p) => p.label)).toEqual(['2024-01', '2024-02', '2024-03', '2024-04', '2024-05'])
    expect(line.data[0].value).toBe(3000)
    expect(plan.insights[0].text).toBe('Total Amount rose 267% from 2024-01 to 2024-05.')
  })

  it('breaks several measures down by category', () => {
    expect(series(chart('bar-Region-Amount')).data[0]).toEqual({ label: 'North', value: 17000 })
    expect(chart('bar-Region-Price')?.kind).toBe('bar')
    expect(chart('pie-Region-count')?.kind).toBe('pie')
    expect(plan.insights.some((s) => s.text === 'North accounts for 52% of total Amount.')).toBe(true)
  })

  it('reports a calculated column once instead of charting it', () => {
    expect(plan.charts.some((c) => c.y === 'Cost' || c.x === 'Cost')).toBe(false)
    expect(plan.insights.map((s) => s.text)).toContain(
      'Cost moves in lockstep with Amount, so it is probably calculated from it.')
    expect(plan.charts.filter((c) => c.kind === 'scatter').length).toBeLessThanOrEqual(2)
  })

  it('keeps every insight link pointing at a chart that was kept', () => {
    const ids = new Set(plan.charts.map((c) => c.id))
    for (const s of plan.insights) if (s.chartId) expect(ids.has(s.chartId)).toBe(true)
    expect(plan.charts.length).toBeLessThanOrEqual(12)
  })

  it('shows the top of long lists and skips near-unique labels', () => {
    // Several short lists come first in the file; Product must still get a breakdown.
    const rows = Array.from({ length: 200 }, (_, i) =>
      [`Product ${i % 40}`, `Customer ${i}`, ['North', 'South', 'East', 'West'][i % 4], (i * 37) % 500 + 10,
        ['Online', 'Retail', 'Partner'][i % 3], ['A', 'B', 'C', 'D', 'E'][i % 5], ['Gold', 'Silver', 'Bronze'][i % 3]])
    const p = fromRows(['Product', 'Customer', 'Region', 'Sales', 'Channel', 'Team', 'Tier'], rows)
    const top = series(p.charts.find((c) => c.id === 'bar-Product-Sales'))
    expect(top.title).toBe('Top Product by Sales')
    expect(top.data).toHaveLength(10)
    expect(top.data[9].label).toBe('Other')
    expect(top.data.reduce((s, d) => s + d.value, 0)).toBe(rows.reduce((s, r) => s + (r[3] as number), 0))
    expect(p.charts.some((c) => c.x === 'Customer')).toBe(false)
    // The short Region list outranks the long Product list.
    expect(p.charts.findIndex((c) => c.x === 'Region')).toBeLessThan(p.charts.findIndex((c) => c.x === 'Product'))
  })

  it('leaves a partly covered last period out of the trend insight', () => {
    const rows = Array.from({ length: 44 }, (_, i) =>
      [new Date(Date.UTC(2024, 0, 1) + i * 3 * 86_400_000).toISOString().slice(0, 10), 100 + i * 5])
    // Last row is 2024-05-09: May is barely covered.
    const p = fromRows(['Date', 'Sales'], rows)
    const line = series(p.charts[0])
    expect(line.data.at(-1)?.label).toBe('2024-05')
    expect(line.note).toBe('2024-05 is only partly covered by the data.')
    expect(p.insights[0].text).toMatch(/^Total Sales rose \d+% from 2024-01 to 2024-04\.$/)
  })

  it('falls back to counts when there are no measures', () => {
    const p = planDashboard(cleanTable(tableFromText('Name,Team\nA,Red\nB,Red\nC,Blue\nD,Red'), 'x.csv'))
    expect(p.kpis).toHaveLength(1)
    expect(p.charts[0]).toMatchObject({ kind: 'pie', x: 'Team', agg: 'count' })
    expect(p.insights[0].text).toBe('The most common Team is Red (75% of records).')
  })
})

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as echarts from 'echarts/core'
import {
  BarChart, GaugeChart, HeatmapChart, LineChart, PieChart, ScatterChart,
} from 'echarts/charts'
import {
  DataZoomComponent, GridComponent, LegendComponent, TooltipComponent, VisualMapComponent,
} from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { optionFor } from '../src/components/chartOptions'
import { cleanTable, type Cell } from '../src/data/cleaning'
import { filterRows, planDashboard, refreshKpis, type ChartSpec } from '../src/data/planner'
import { monthsOf, periodLabel, periodRange, presetRange, yearLabel, yearsBetween } from '../src/data/periods'
import { tableFromText } from '../src/data/reader'

echarts.use([
  LineChart, BarChart, PieChart, ScatterChart, HeatmapChart, GaugeChart,
  TooltipComponent, LegendComponent, GridComponent, DataZoomComponent, VisualMapComponent,
  SVGRenderer,
])

const fromRows = (header: string[], rows: Cell[][]) => cleanTable({ matrix: [header, ...rows] }, 'gen.csv')
const messy = cleanTable(tableFromText(readFileSync('demo-datasets/messy_sales.csv', 'utf8')), 'messy.csv')

// Two years of a small P&L: covers every chart kind between the datasets.
const pnl = fromRows(
  ['Date', 'Department', 'Revenue', 'Cost', 'Tax', 'Profit', 'Budget', 'Price', 'Qty'],
  Array.from({ length: 300 }, (_, i) => {
    const revenue = 1000 + ((i * 37) % 23) * 100
    const cost = 400 + ((i * 11) % 17) * 30
    const tax = Math.round(revenue * 0.1)
    const day = new Date(Date.UTC(2023, 0, 1) + i * 2.4 * 86_400_000).toISOString().slice(0, 10)
    return [day, ['Sales', 'HR', 'IT', 'Ops'][i % 4], revenue, cost, tax, revenue - cost - tax, 1500, 50 + ((i * 7) % 13), 1 + (i % 6)]
  })
)

const charts = [messy, pnl].flatMap((d) => {
  const plan = planDashboard(d)
  return [...plan.featured, ...plan.sections.flatMap((s) => s.charts)]
})

describe('chart options', () => {
  it('covers most chart kinds across the sample data', () => {
    const kinds = new Set(charts.map((c) => c.kind))
    expect(kinds.size).toBeGreaterThanOrEqual(8)
  })

  it.each(charts.map((c) => [c.id, c] as [string, ChartSpec]))('%s renders in ECharts', (_, spec) => {
    const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 600, height: 300 })
    chart.setOption(optionFor(spec))
    expect(chart.renderToSVGString().length).toBeGreaterThan(500)
    chart.dispose()
  })

  it('floats waterfall steps on an invisible base', () => {
    const spec = charts.find((c) => c.kind === 'waterfall')!
    const series = (optionFor(spec).series as { data: (number | { value: number })[] }[])
    const [revenue, cost] = spec.series[0].values as number[]
    expect(series[0].data[1]).toBe(revenue + cost) // cost is negative: its bar starts where revenue ends minus cost
    expect((series[1].data[1] as { value: number }).value).toBe(-cost)
  })
})

describe('filterRows', () => {
  const rows = messy.rows
  it('returns the same array when nothing is picked', () => {
    expect(filterRows(rows, {})).toBe(rows)
  })
  it('keeps a date range and chosen categories', () => {
    const out = filterRows(rows, { date: 'Order Date', from: '2024-03-01', to: '2024-03-31', dim: 'Region', keep: ['North'] })
    expect(out.length).toBeGreaterThan(0)
    for (const r of out) {
      expect(String(r['Order Date']).slice(0, 7)).toBe('2024-03')
      expect(r['Region']).toBe('North')
    }
  })
})

describe('search and periods', () => {
  it('search keeps rows with the text in any cell, ignoring case', () => {
    const out = filterRows(messy.rows, { search: { text: 'nOrTh' } })
    expect(out.length).toBeGreaterThan(0)
    expect(out.length).toBeLessThan(messy.rows.length)
    expect(out.every((r) => Object.values(r).some((v) => String(v).toLowerCase().includes('north')))).toBe(true)
    expect(filterRows(messy.rows, { search: { text: '  ' } })).toBe(messy.rows)
  })

  it('presets are counted back from the last day in the data', () => {
    expect(presetRange('today', '2024-06-14')).toEqual({ from: '2024-06-14', to: '2024-06-14' })
    expect(presetRange('month', '2024-02-10')).toEqual({ from: '2024-02-01', to: '2024-02-29' })
    expect(presetRange('quarter', '2024-06-14')).toEqual({ from: '2024-04-01', to: '2024-06-30' })
    expect(presetRange('fy', '2024-06-14')).toEqual({ from: '2024-04-01', to: '2025-03-31' })
    expect(presetRange('fy', '2024-02-10')).toEqual({ from: '2023-04-01', to: '2024-03-31' })
  })

  it('picks a calendar or financial year', () => {
    expect(presetRange('year', '2024-06-14', 2022)).toEqual({ from: '2022-01-01', to: '2022-12-31' })
    expect(presetRange('fy', '2024-06-14', 2022)).toEqual({ from: '2022-04-01', to: '2023-03-31' })
    expect(yearsBetween('2022-05-01', '2024-02-10', 'year')).toEqual([2024, 2023, 2022])
    expect(yearsBetween('2022-05-01', '2024-02-10', 'fy')).toEqual([2023, 2022])
    expect(yearLabel(2023, 'fy')).toBe('FY 2023–24')
  })

  it('turns a picked period into dates and a label', () => {
    const fy = { kind: 'year', type: 'fy', year: 2025 } as const
    expect(periodRange(fy, '2026-01-10')).toEqual({ from: '2025-04-01', to: '2026-03-31' })
    expect(periodLabel(fy)).toBe('FY 2025–26')
    const m = { kind: 'month', type: 'fy', month: '2024-02' } as const
    expect(periodRange(m, '2026-01-10')).toEqual({ from: '2024-02-01', to: '2024-02-29' })
    expect(periodLabel(m)).toBe('Feb 2024')
    expect(periodRange({ kind: 'all', type: 'fy' }, '2026-01-10')).toEqual({})
    expect(monthsOf(2025, 'fy')[0]).toBe('2025-04')
    expect(monthsOf(2025, 'fy')[11]).toBe('2026-03')
    expect(monthsOf(2025, 'year')[0]).toBe('2025-01')
  })

  it('search can look in one column and match exactly', () => {
    const rows = [{ Region: 'North', City: 'North Bay' }, { Region: 'South', City: 'North Pole' }]
    expect(filterRows(rows, { search: { text: 'north', column: 'Region' } })).toHaveLength(1)
    expect(filterRows(rows, { search: { text: 'north' } })).toHaveLength(2)
    expect(filterRows(rows, { search: { text: 'north', column: 'City', exact: true } })).toHaveLength(0)
    expect(filterRows(rows, { search: { text: 'NORTH bay', column: 'City', exact: true } })).toHaveLength(1)
  })
})

describe('refreshKpis', () => {
  const plan = planDashboard(pnl)
  it('works the cards out again for the rows that are left', () => {
    const filter = { date: plan.timeline, from: '2023-01-01', to: '2023-03-31' }
    const rows = filterRows(pnl.rows, filter)
    const out = refreshKpis(plan.kpis, pnl.rows, filter)
    expect(out.map((k) => k.id)).toEqual(plan.kpis.map((k) => k.id))
    const revenue = out.find((k) => k.id === 'kpi-Revenue')!
    expect(revenue.value).toBe(rows.reduce((s, r) => s + Number(r['Revenue']), 0))
    expect(revenue.value).toBeLessThan(plan.kpis.find((k) => k.id === 'kpi-Revenue')!.value)
  })
})

// Column names and values come from the uploaded file, and ECharts inserts a formatter's result as HTML.
describe('hover boxes', () => {
  const bad = '<img src=x onerror=alert(1)>'
  const spec = (kind: ChartSpec['kind']): ChartSpec => ({
    id: kind, kind, title: bad, insight: bad, section: 'Performance', score: 0, format: 'number',
    measures: [{ name: bad, agg: 'sum', format: 'number' }, { name: bad, agg: 'sum', format: 'number' }],
    dims: [bad],
    labels: [bad, bad],
    series: [{ name: bad, values: [1, 2] }, { name: bad, values: [3, 4] }],
  })
  const item: Partial<Record<ChartSpec['kind'], unknown>> = {
    waterfall: [{ dataIndex: 0 }],
    heatmap: { value: [0, 0, 1] },
    scatter: { value: [1, 2] },
    line: [{ axisValue: bad, seriesName: bad, value: 1 }],
    multiXAxisLine: [{ axisValue: bad, seriesName: bad, value: 1 }],
  }

  it.each(Object.keys(item) as ChartSpec['kind'][])('shows text from the file as text (%s)', (kind) => {
    const tooltip = optionFor(spec(kind)).tooltip as { formatter: (p: unknown) => string }
    const html = tooltip.formatter(item[kind])
    expect(html).not.toContain('<img')
    expect(html).toContain('img src=x') // still readable
  })
})

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { arrangeCharts, pillText, topSix } from '../src/components/arrange'
import { optionFor } from '../src/components/chartOptions'
import { timeOrder } from '../src/data/periods'
import { cleanTable } from '../src/data/cleaning'
import { changeTone, groupChanges, planDashboard, type ChartSpec } from '../src/data/planner'
import { tableFromText } from '../src/data/reader'

const data = cleanTable(tableFromText(readFileSync('demo-datasets/messy_sales.csv', 'utf8')), 'messy_sales.csv')
const plan = planDashboard(data)

describe('chart layout', () => {
  it('shows 3 charts and keeps every other one under "more"', () => {
    const { main, rest } = arrangeCharts(plan)
    const all = [...plan.featured, ...plan.sections.flatMap((s) => s.charts)]
    expect(main).toHaveLength(3)
    expect([...main, ...rest.flatMap((s) => s.charts)].map((c) => c.id).sort()).toEqual(all.map((c) => c.id).sort())
  })

  it('cuts ranked bars to 6 plus "Other" without losing the total', () => {
    const base = plan.featured.find((c) => c.kind === 'ranked')!
    const values = [9, 8, 7, 6, 5, 4, 3, 2, 1]
    const cut = topSix({ ...base, labels: values.map(String), series: [{ name: 'x', values }], measures: [{ ...base.measures[0], agg: 'sum' }] })
    expect(cut.labels).toHaveLength(7)
    expect(cut.series[0].values).toEqual([9, 8, 7, 6, 5, 4, 6])
  })

  it('gives each category its own change for the same periods as the cards', () => {
    // Four whole months, so the planner compares the last two.
    const rows = ['01', '02', '03', '04'].flatMap((m) =>
      ['01', '08', '15', '22', '28'].flatMap((day) => [
        { Day: `2024-${m}-${day}`, Team: 'A', Cost: m === '04' ? 150 : 100 },
        { Day: `2024-${m}-${day}`, Team: 'B', Cost: m === '04' ? 50 : 100 },
      ]))
    const found = groupChanges({ name: 'Cost', agg: 'sum', format: 'money' }, 'Team', rows, { date: 'Day' })!
    expect(found.label).toBe('Apr 2024 vs Mar 2024')
    expect(found.changes.get('A')).toEqual({ change: 50, tone: 'bad' }) // cost up is bad
    expect(found.changes.get('B')).toEqual({ change: -50, tone: 'good' })
  })
})

describe('change colours', () => {
  const tone = (name: string) => changeTone({ id: name, label: name, value: 0, format: 'number', measure: { name, agg: 'sum', format: 'number' }, change: 5 })

  it.each([
    ['Amount', 'good'], ['Qty', 'good'], ['Units Sold', 'good'],
    ['Cost Amount', 'bad'], ['Tax Amount', 'bad'],
    ['Discount Amount', 'flat'], ['Amount Due', 'flat'], ['Returned Qty', 'flat'], ['Customer Age', 'flat'],
  ])('a rise in %s is %s', (name, expected) => {
    expect(tone(name)).toBe(expected)
  })
})

describe('second trend', () => {
  it('stays reachable under "more" once', () => {
    const rows = Array.from({ length: 365 }, (_, i) => {
      const day = new Date(Date.UTC(2023, 0, 1) + i * 2 * 86_400_000).toISOString().slice(0, 10)
      return [day, ['A', 'B', 'C'][i % 3], 100 + ((i * 37) % 90), 20 + ((i * 11) % 70)]
    })
    const data = cleanTable({ matrix: [['Date', 'Team', 'Revenue', 'Cost'], ...rows] }, 't.csv')
    const p = planDashboard(data)
    const { main, rest } = arrangeCharts(p, data.rows)
    const trends = [...main, ...rest.flatMap((s) => s.charts)].filter((c) => (c.kind === 'multiXAxisLine' || c.kind === 'line') && c.measures[0].name === p.kpis[1].measure?.name)
    expect(trends).toHaveLength(1)
    expect(main).not.toContain(trends[0])
  })
})

describe('ranked bar scale', () => {
  const spec = {
    ...plan.featured.find((c) => c.kind === 'ranked')!,
    labels: ['A', 'B', 'Other'],
    series: [{ name: 'x', values: [100, 40, 900] }],
  }
  const option = optionFor(spec) as { xAxis: { max: number }; series: { data: { value: number | null }[] }[] }

  it('fills most of the track with the largest named item', () => {
    expect(100 / option.xAxis.max).toBeGreaterThan(0.85)
    expect(100 / option.xAxis.max).toBeLessThan(1)
  })

  it('draws no track or bar for "Other"', () => {
    expect(option.series.map((s) => s.data[2].value)).toEqual([null, null])
  })
})

describe('time order', () => {
  it.each([
    [['Q3 FY25', 'Q1 FY25', 'Q4 FY24', 'Q2 FY25'], ['Q4 FY24', 'Q1 FY25', 'Q2 FY25', 'Q3 FY25']],
    [['Mar', 'January', 'Feb'], ['January', 'Feb', 'Mar']],
    [['Jan-25', 'Dec-24'], ['Dec-24', 'Jan-25']],
    [['2025', '2023', '2024'], ['2023', '2024', '2025']],
    [['FY 2024–25', 'FY 2023–24'], ['FY 2023–24', 'FY 2024–25']],
    [['2024-11', '2024-02'], ['2024-02', '2024-11']],
  ])('sorts %j oldest first', (labels, expected) => {
    expect(timeOrder(labels)).toEqual(expected)
  })

  it('leaves other categories alone', () => {
    expect(timeOrder(['North', 'South'])).toBeNull()
    expect(timeOrder(['Q1', 'Premium'])).toBeNull()
    expect(timeOrder(['Mark', 'Junior'])).toBeNull()
  })

  it('orders every chart grouped by quarter, even when a later quarter is bigger', () => {
    const rows = Array.from({ length: 60 }, (_, i) => {
      const q = i % 4
      return [`Q${q + 1} FY25`, ['A', 'B', 'C'][i % 3], [300, 100, 400, 200][q] + i, [50, 90, 20, 70][q] + (i % 7)]
    })
    const quarters = planDashboard(cleanTable({ matrix: [['Quarter', 'Team', 'Revenue', 'Units'], ...rows] }, 'q.csv'))
    const charts: ChartSpec[] = [...quarters.featured, ...quarters.sections.flatMap((s) => s.charts)].filter((c) => c.dims.includes('Quarter'))
    const expected = ['Q1 FY25', 'Q2 FY25', 'Q3 FY25', 'Q4 FY25']
    expect(charts.length).toBeGreaterThan(0)
    for (const c of charts) {
      const shown = c.labels.includes(expected[0]) ? c.labels : c.series.map((s) => s.name)
      expect(shown).toEqual(expected)
    }
  })

  it('keeps the latest 6 periods in the ranked bars and folds the rest into "Earlier"', () => {
    const labels = ['2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025']
    const base = plan.featured.find((c) => c.kind === 'ranked')!
    const cut = topSix({ ...base, labels, series: [{ name: 'x', values: [1, 2, 3, 4, 5, 6, 7, 8] }], measures: [{ ...base.measures[0], agg: 'sum' }] })
    expect(cut.labels).toEqual(['Earlier', ...labels.slice(2)])
    expect(cut.series[0].values).toEqual([3, 3, 4, 5, 6, 7, 8])
  })
})

describe('change pill rule', () => {
  // Four whole months of one team; the last two are compared.
  const found = (marchRows: number, marchEach: number) => {
    const days = ['01', '07', '14', '21', '28']
    const month = (m: string, count: number, each: number) =>
      days.slice(0, count).map((d) => ({ Day: `2024-${m}-${d}`, Team: 'A', Sales: each }))
    const rows = [...month('01', 5, 100), ...month('02', 5, 100), ...month('03', marchRows, marchEach), ...month('04', 5, 100)]
    return groupChanges({ name: 'Sales', agg: 'sum', format: 'number' }, 'Team', rows, { date: 'Day', from: '2024-04-01', to: '2024-04-30' })!.changes.get('A')
  }

  it('needs at least 5 rows in the previous period', () => {
    expect(found(5, 50)).toBeDefined()
    expect(found(4, 100)).toBeUndefined()
  })

  it('needs a previous value of at least 10% of this one', () => {
    expect(found(5, 10)?.change).toBe(900)
    expect(found(5, 9)).toBeUndefined()
  })

  it.each([[313, '(>+200%)'], [200, '(+200%)'], [12, '(+12%)'], [0, '(0%)'], [-90, '(−90%)'], [-97, '(<−90%)']])('shows %i as %s', (change, text) => {
    expect(pillText(change)).toBe(text)
  })
})

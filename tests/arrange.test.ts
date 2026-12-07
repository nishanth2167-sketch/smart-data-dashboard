import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { arrangeCharts, topSix } from '../src/components/arrange'
import { cleanTable } from '../src/data/cleaning'
import { changeTone, groupChanges, planDashboard } from '../src/data/planner'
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
      ['01', '15', '28'].flatMap((day) => [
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

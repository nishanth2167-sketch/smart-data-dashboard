// Self-check for the dashboard cards and the target gauge. Run: node scripts/check-planner.mjs
import assert from 'node:assert/strict'
import { runnerImport } from 'vite'

const load = async (path) => (await runnerImport(path)).module
const { changeTone, refreshKpis } = await load('/src/data/planner.ts')

// Two sales a month, early and late, so every month counts as whole.
const rows = [['2026-07', 50], ['2026-08', 100], ['2026-09', 200], ['2026-10', 300]]
  .flatMap(([month, v]) => [{ d: `${month}-02`, Cost: v / 2, r: 'N' }, { d: `${month}-29`, Cost: v / 2, r: 'S' }])
const card = { id: 'k', label: 'Total Cost', value: 0, format: 'number', measure: { name: 'Cost', agg: 'sum', format: 'number' } }
const run = (filter) => refreshKpis([card], rows, { date: 'd', ...filter })[0]

const all = run({})
assert.deepEqual([all.value, all.change, all.changeLabel], [650, 50, 'Oct 2026 vs Sep 2026'])
assert.equal(changeTone(all), 'bad') // a rising cost is not green
const sep = run({ from: '2026-09-01', to: '2026-09-30' })
assert.deepEqual([sep.value, sep.change, sep.changeLabel], [200, 100, 'Sep 2026 vs Aug 2026'])
assert.equal(run({ from: '2026-07-01', to: '2026-07-31' }).change, undefined) // nothing before it
assert.equal(run({ from: '2026-09-02', to: '2026-10-29' }).change, undefined) // custom range
assert.equal(run({ dim: 'r', keep: ['N'] }).value, 325) // chips reach the cards

// A whole file, from raw cells to the plan.
const { cleanTable } = await load('/src/data/cleaning.ts')
const { planDashboard } = await load('/src/data/planner.ts')
const matrix = [['Order Date', 'Product', 'Revenue', 'Cost']]
for (let i = 0; i < 120; i++) {
  const day = new Date(Date.UTC(2025, 0, 1) + i * 5 * 864e5).toISOString().slice(0, 10)
  matrix.push([day, ['A', 'B', 'C', 'D'][i % 4], String(100 + ((i * 37) % 90)), String(40 + ((i * 11) % 50))])
}
matrix.push(['', '', '', '']) // end-of-file newline
const dataset = cleanTable({ matrix }, 'sales.csv')
assert.deepEqual([dataset.report.rowsRead, dataset.report.rowsKept], [120, 120]) // nothing "removed"

const plan = planDashboard(dataset)
assert.deepEqual(plan.featured.map((c) => c.kind), ['multiXAxisLine', 'ranked', 'waterfall'])
assert.ok(plan.featured.every((c) => c.measures[0].name === 'Revenue'))
const rest = plan.sections.flatMap((s) => s.charts)
const keys = rest.filter((c) => c.kind !== 'scatter').map((c) => [c.kind, c.date, ...c.dims].join('|'))
assert.equal(new Set(keys).size, keys.length) // no repeats

assert.deepEqual(plan.kpis.map((k) => k.label), ['Total Revenue', 'Total Cost']) // main first, no Records card

console.log('planner checks passed')

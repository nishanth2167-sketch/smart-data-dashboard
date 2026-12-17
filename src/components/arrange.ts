// Where the planner's charts go on screen. Nothing is recalculated here.

import { isFolded, timeOrder } from '../data/periods'
import { refreshChart, type ChartSpec, type DashboardPlan, type Section, type SectionName } from '../data/planner'

const SECTION_ORDER: SectionName[] = ['Performance', 'Composition', 'Relationships', 'Distribution and quality']
export const isTrend = (c: ChartSpec) => c.kind === 'multiXAxisLine' || c.kind === 'line' || c.kind === 'stackedLine'
const BARS_SHOWN = 6

// The three on show: ranked bars, two measures side by side, then the trend. The side-by-side
// chart comes from the planner's other picks; whatever it replaces moves under "more".
export function arrangeCharts(plan: DashboardPlan, rows?: Parameters<typeof refreshChart>[1]): { main: ChartSpec[]; rest: Section[] } {
  const all = plan.sections.flatMap((s) => s.charts)
  const ranked = plan.featured.find((c) => c.kind === 'ranked')
  const trend = plan.featured.find(isTrend)
  const pairs = all.filter((c) => c.kind === 'multiBar' && !c.date && c.measures.length > 1)
  const compare = ranked && (pairs.find((c) => c.dims[0] !== ranked.dims[0]) ?? pairs[0])
  const others = plan.featured.filter((c) => c !== ranked && c !== trend)
  // Of the three slots, the trend keeps one; the planner's other picks fill what is left.
  const halves = [ranked, compare, ...others].filter((c): c is ChartSpec => !!c).slice(0, trend ? 2 : 3)
  const main = trend ? [...halves, trend] : halves
  const moved = plan.featured.filter((c) => !main.includes(c))
  // The second headline measure keeps its own trend, one click away.
  const measure = plan.kpis[1]?.measure
  const charted = (c: ChartSpec) => isTrend(c) && !c.dims.length && c.measures[0]?.name === measure?.name
  if (rows && trend && measure && ![...plan.featured, ...all].some(charted)) {
    const second = refreshChart({ ...trend, id: `${trend.id}-2`, measures: [measure] }, rows)
    if (second) moved.push(second)
  }
  const rest = SECTION_ORDER.map((name) => ({
    name,
    charts: [
      ...moved.filter((c) => c.section === name),
      ...(plan.sections.find((s) => s.name === name)?.charts ?? []).filter((c) => !main.includes(c)),
    ],
  })).filter((s) => s.charts.length > 0)
  return { main, rest }
}

// The ranked bars show 6 groups: the biggest, then "Other"; periods show the latest, after "Earlier".
export function topSix(spec: ChartSpec): ChartSpec {
  const values = spec.series[0].values as number[]
  const named = spec.labels.map((_, i) => i).filter((i) => !isFolded(spec.labels[i]))
  if (named.length <= BARS_SHOWN) return spec
  const time = !!timeOrder(spec.labels)
  const kept = time ? named.slice(-BARS_SHOWN) : named.slice(0, BARS_SHOWN)
  const rest = values.reduce((s, v, i) => (kept.includes(i) ? s : s + v), 0)
  const labels = kept.map((i) => spec.labels[i])
  const shown = kept.map((i) => values[i])
  // Averages can't be added up, so what is left over is simply not shown.
  if (spec.measures[0].agg === 'sum') {
    if (time) {
      labels.unshift('Earlier')
      shown.unshift(rest)
    } else {
      labels.push('Other')
      shown.push(rest)
    }
  }
  return { ...spec, labels, series: [{ ...spec.series[0], values: shown }] }
}

// The change beside a ranked bar. Big swings are capped: past +200% or −90% the exact figure says little.
export function pillText(change: number): string {
  if (change > 200) return '(>+200%)'
  if (change < -90) return '(<−90%)'
  const sign = change > 0 ? '+' : change < 0 ? '−' : ''
  return `(${sign}${Math.abs(change)}%)`
}

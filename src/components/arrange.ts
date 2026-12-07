// Where the planner's charts go on screen. Nothing is recalculated here.

import type { ChartSpec, DashboardPlan, Section, SectionName } from '../data/planner'

const SECTION_ORDER: SectionName[] = ['Performance', 'Composition', 'Relationships', 'Distribution and quality']
export const isTrend = (c: ChartSpec) => c.kind === 'multiXAxisLine' || c.kind === 'line' || c.kind === 'stackedLine'
const BARS_SHOWN = 6

// The three on show: ranked bars, two measures side by side, then the trend. The side-by-side
// chart comes from the planner's other picks; whatever it replaces moves under "more".
export function arrangeCharts(plan: DashboardPlan): { main: ChartSpec[]; rest: Section[] } {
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
  const rest = SECTION_ORDER.map((name) => ({
    name,
    charts: [
      ...moved.filter((c) => c.section === name),
      ...(plan.sections.find((s) => s.name === name)?.charts ?? []).filter((c) => !main.includes(c)),
    ],
  })).filter((s) => s.charts.length > 0)
  return { main, rest }
}

// The ranked bars show the top 6; totals fold everything after them into "Other".
export function topSix(spec: ChartSpec): ChartSpec {
  if (spec.labels.length <= BARS_SHOWN) return spec
  const values = spec.series[0].values as number[]
  const adds = spec.measures[0].agg === 'sum'
  const rest = values.slice(BARS_SHOWN).reduce((s, v) => s + v, 0)
  return {
    ...spec,
    labels: [...spec.labels.slice(0, BARS_SHOWN), ...(adds ? ['Other'] : [])],
    series: [{ ...spec.series[0], values: [...values.slice(0, BARS_SHOWN), ...(adds ? [rest] : [])] }],
  }
}

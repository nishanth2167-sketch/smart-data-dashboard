import type { CleanedColumn, CleanedDataset } from './cleaning'
import { SUM_WORDS, nameHas } from './semantic'

// ---------- Types ----------

export type Agg = 'sum' | 'avg' | 'count'
export type ValueFormat = 'number' | 'money' | 'percent'

export type Kpi = {
  id: string
  label: string
  value: number
  format: ValueFormat
  currency?: string
  detail?: string
}

export type Point = { label: string; value: number }

type ChartBase = {
  id: string
  title: string
  score: number // higher = shown first
  format: ValueFormat // how to format the value axis
  currency?: string
  note?: string // caveat to show under the chart, e.g. an incomplete period
}

export type SeriesChart = ChartBase & {
  kind: 'line' | 'bar' | 'pie' | 'histogram'
  x: string
  y?: string // measure column; absent for row counts and histograms
  agg: Agg
  data: Point[]
}

export type ScatterChart = ChartBase & {
  kind: 'scatter'
  x: string
  y: string
  r: number // Pearson correlation
  data: { x: number; y: number }[]
}

export type ChartSpec = SeriesChart | ScatterChart

export type Insight = { text: string; score: number; chartId?: string }

export type DashboardPlan = { kpis: Kpi[]; charts: ChartSpec[]; insights: Insight[] }

// ---------- Tuning ----------

const MAX_KPI_MEASURES = 4
const MAX_CHARTS = 12
const MAX_INSIGHTS = 6
const MAX_BARS = 10
const MAX_PIE_SLICES = 6
const MAX_BREAKDOWN_MEASURES = 3 // numbers broken down by each category
const MAX_BREAKDOWN_CATEGORIES = 4 // categories used for those breakdowns
const MAX_SCATTERS = 2
const MAX_SCATTER_POINTS = 500
const MIN_CORRELATION = 0.5
const LOCKSTEP_CORRELATION = 0.98 // above this a column is almost surely calculated from another
const NEAR_UNIQUE = 0.8 // a "category" with more distinct values than this share of rows is a label
const MIN_PAIRS = 8

// Numbers that are labels on a timeline or a list, never summed or averaged
const NOT_MEASURE_WORDS = ['year', 'yr', 'month', 'week', 'quarter', 'rank']

// ---------- Helpers ----------

type Measure = {
  col: CleanedColumn
  agg: 'sum' | 'avg'
  format: ValueFormat
  values: (number | null)[]
}

type Category = {
  col: CleanedColumn
  keys: (string | null)[]
  counts: Map<string, number>
}

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null

function formatOf(col: CleanedColumn): ValueFormat {
  if (col.percent || col.semantic === 'Percentage') return 'percent'
  if (col.currency || col.semantic === 'Money') return 'money'
  return 'number'
}

// Totals make sense for revenue or quantity; prices, ages, salaries and rates are averaged.
function aggOf(col: CleanedColumn, format: ValueFormat): 'sum' | 'avg' {
  if (format === 'percent') return 'avg'
  return nameHas(col.name, SUM_WORDS) || col.semantic === 'Quantity' ? 'sum' : 'avg'
}

function categoryKey(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  return String(v)
}

// Groups rows by key and aggregates a measure (or counts rows when values is null).
function group(keys: (string | null)[], values: (number | null)[] | null, agg: Agg): Map<string, number> {
  const sum = new Map<string, number>()
  const n = new Map<string, number>()
  keys.forEach((k, i) => {
    if (k === null) return
    const v = values ? values[i] : 1
    if (v === null) return
    sum.set(k, (sum.get(k) ?? 0) + v)
    n.set(k, (n.get(k) ?? 0) + 1)
  })
  if (agg !== 'avg') return sum
  return new Map([...sum].map(([k, s]) => [k, s / n.get(k)!]))
}

// Biggest first; the tail is folded into "Other" where adding it up makes sense.
function topN(map: Map<string, number>, limit: number, agg: Agg): Point[] {
  const sorted = [...map].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)
  if (sorted.length <= limit) return sorted
  if (agg === 'avg') return sorted.slice(0, limit)
  const rest = sorted.slice(limit - 1).reduce((s, p) => s + p.value, 0)
  return [...sorted.slice(0, limit - 1), { label: 'Other', value: rest }]
}

function pearson(a: (number | null)[], b: (number | null)[]): { r: number; n: number } {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i]
    if (x === null || y === null) continue
    n++; sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y
  }
  const den = Math.sqrt((n * saa - sa * sa) * (n * sbb - sb * sb))
  return { r: n < 2 || den === 0 ? 0 : (n * sab - sa * sb) / den, n }
}

const DAY = 86_400_000

type Period = 'day' | 'month' | 'year'

// Daily for short ranges, monthly up to three years, yearly beyond that.
function periodFor(spanDays: number): Period {
  if (spanDays > 3 * 365) return 'year'
  if (spanDays > 62) return 'month'
  return 'day'
}

const periodKey = (iso: string, p: Period) => iso.slice(0, p === 'year' ? 4 : p === 'month' ? 7 : 10)

// First and last day (UTC ms) of the period a key names.
function periodBounds(key: string, p: Period): [number, number] {
  const y = Number(key.slice(0, 4))
  if (p === 'year') return [Date.UTC(y, 0, 1), Date.UTC(y, 11, 31)]
  if (p === 'month') {
    const m = Number(key.slice(5, 7))
    return [Date.UTC(y, m - 1, 1), Date.UTC(y, m, 0)]
  }
  const t = Date.parse(key)
  return [t, t]
}

// A period is partial when the data starts well after it begins or stops well before it ends.
// shortcut: assumes rows are spread through the period; a dataset with one row per month on the
// 1st reads every last month as partial. Upgrade to a cadence check if that shows up.
function partialEdges(first: string, last: string, min: number, max: number, p: Period) {
  if (p === 'day') return { first: false, last: false }
  const slack = (p === 'year' ? 31 : 7) * DAY
  return {
    first: min - periodBounds(first, p)[0] > slack,
    last: periodBounds(last, p)[1] - max > slack,
  }
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

export function formatValue(value: number, format: ValueFormat, currency?: string): string {
  const s = compact.format(value)
  if (format === 'percent') return `${s}%`
  if (format === 'money') return `${currency ?? ''}${s}`
  return s
}

const pct = (part: number, whole: number) => Math.round((part / whole) * 100)

const aggWord = (agg: Agg) => (agg === 'sum' ? 'Total' : agg === 'avg' ? 'Average' : 'Count')

const listing = (names: string[]) =>
  names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

// ---------- Planner ----------

export function planDashboard(dataset: CleanedDataset): DashboardPlan {
  const { rows, columns } = dataset
  const charts: ChartSpec[] = []
  const insights: Insight[] = []

  const measures: Measure[] = columns
    .filter((c) => c.kind === 'Number' && !nameHas(c.name, NOT_MEASURE_WORDS))
    .map((col) => {
      const format = formatOf(col)
      return { col, format, agg: aggOf(col, format), values: rows.map((r) => num(r[col.name])) }
    })
    .filter((m) => m.values.filter((v) => v !== null).length >= 2)
    // Totals of money first, then other totals, then averages; ties keep file order.
    .map((m, i) => ({ m, w: (m.agg === 'sum' ? 2 : 0) + (m.format === 'money' ? 1 : 0), i }))
    .sort((a, b) => b.w - a.w || a.i - b.i)
    .map(({ m }) => m)

  // ----- How the measures relate -----
  // A measure in lockstep with a more important one (Cost = 60% of Revenue) adds nothing to a
  // chart, so it keeps its KPI but is left out of trends, breakdowns and scatters.
  const lockstepWith = new Map<Measure, Measure>()
  const related: { x: Measure; y: Measure; r: number; n: number }[] = []
  for (let a = 0; a < measures.length; a++) {
    for (let b = a + 1; b < measures.length; b++) {
      const x = measures[a], y = measures[b]
      if (lockstepWith.has(x) || lockstepWith.has(y)) continue
      const { r, n } = pearson(x.values, y.values)
      if (n < MIN_PAIRS) continue
      if (Math.abs(r) >= LOCKSTEP_CORRELATION) lockstepWith.set(y, x)
      else if (Math.abs(r) >= MIN_CORRELATION) related.push({ x, y, r, n })
    }
  }
  const independent = measures.filter((m) => !lockstepWith.has(m))
  const primary = independent[0]

  const usable = columns
    .filter((c) => c.kind === 'Category' || c.kind === 'Boolean')
    .map((col): Category => {
      const keys = rows.map((r) => categoryKey(r[col.name]))
      return { col, keys, counts: group(keys, null, 'count') }
    })
    .filter((c) => {
      const filled = c.keys.filter((k) => k !== null).length
      return c.counts.size >= 2 && c.counts.size <= filled * NEAR_UNIQUE
    })
  // Alternate readable groupings (Region, Channel) with long lists (Product, Customer) so both
  // reach the breakdown slots; two-value columns (Yes/No, SMB/Enterprise) come last.
  const short = usable.filter((c) => c.counts.size > 2 && c.counts.size <= 12)
  const long = usable.filter((c) => c.counts.size > 12)
  const categories: Category[] = [
    ...Array.from({ length: Math.max(short.length, long.length) }, (_, i) => [short[i], long[i]]).flat(),
    ...usable.filter((c) => c.counts.size === 2),
  ].filter((c): c is Category => c !== undefined)

  const dates = columns.filter((c) => c.kind === 'Date')

  // ----- KPIs -----
  const kpis: Kpi[] = [{ id: 'kpi-rows', label: 'Records', value: rows.length, format: 'number' }]
  for (const m of measures.slice(0, MAX_KPI_MEASURES)) {
    const present = m.values.filter((v): v is number => v !== null)
    const total = present.reduce((s, v) => s + v, 0)
    kpis.push({
      id: `kpi-${m.col.name}`,
      label: `${aggWord(m.agg)} ${m.col.name}`,
      value: m.agg === 'sum' ? total : total / present.length,
      format: m.format,
      currency: m.col.currency,
      detail: present.length < rows.length ? `${rows.length - present.length} missing values` : undefined,
    })
  }

  // ----- Trends over time -----
  for (const d of dates.slice(0, 1)) {
    const raw = rows.map((r) => (typeof r[d.name] === 'string' ? (r[d.name] as string) : null))
    let min = Infinity, max = -Infinity
    for (const v of raw) {
      if (v === null) continue
      const t = Date.parse(v.slice(0, 10))
      if (t < min) min = t
      if (t > max) max = t
    }
    if (!Number.isFinite(min)) continue
    const period = periodFor((max - min) / DAY)
    const keys = raw.map((v) => (v === null ? null : periodKey(v, period)))
    const series = independent.length > 0 ? independent.slice(0, 2) : [null]
    series.forEach((m, i) => {
      const agg: Agg = m ? m.agg : 'count'
      const data = [...group(keys, m ? m.values : null, agg)]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([label, value]) => ({ label, value }))
      if (data.length < 2) return

      const edge = partialEdges(data[0].label, data[data.length - 1].label, min, max, period)
      const partial = [edge.first && data[0].label, edge.last && data[data.length - 1].label].filter(Boolean)
      const id = `line-${d.name}-${m?.col.name ?? 'count'}`
      charts.push({
        id, kind: 'line', x: d.name, y: m?.col.name, agg, data,
        title: m ? `${aggWord(agg)} ${m.col.name} over time` : `Records over time`,
        score: 100 - i * 15,
        format: m?.format ?? 'number',
        currency: m?.col.currency,
        note: partial.length ? `${listing(partial as string[])} ${partial.length > 1 ? 'are' : 'is'} only partly covered by the data.` : undefined,
      })

      // Compare whole periods only: a half-covered month would read as a fall.
      const whole = data.slice(edge.first ? 1 : 0, edge.last ? -1 : undefined)
      if (whole.length < 3 || whole[0].value === 0) return
      const change = pct(whole[whole.length - 1].value - whole[0].value, Math.abs(whole[0].value))
      if (change === 0) return
      const what = m ? `${aggWord(agg).toLowerCase()} ${m.col.name}` : 'the number of records'
      insights.push({
        text: `${what[0].toUpperCase()}${what.slice(1)} ${change > 0 ? 'rose' : 'fell'} ${Math.abs(change)}% from ${whole[0].label} to ${whole[whole.length - 1].label}.`,
        score: 90 - i * 15,
        chartId: id,
      })
    })
  }

  // ----- Breakdowns by category -----
  const breakdown = independent.slice(0, MAX_BREAKDOWN_MEASURES)
  categories.forEach((c, ci) => {
    const name = c.col.name
    const longList = c.counts.size > MAX_BARS
    if (ci < MAX_BREAKDOWN_CATEGORIES) {
      breakdown.forEach((m, mi) => {
        const groups = group(c.keys, m.values, m.agg)
        const data = topN(groups, MAX_BARS, m.agg)
        const id = `bar-${name}-${m.col.name}`
        charts.push({
          id, kind: 'bar', x: name, y: m.col.name, agg: m.agg, data,
          title: `${longList ? `Top ${name} by` : `${aggWord(m.agg)}`} ${m.col.name}${longList ? '' : ` by ${name}`}`,
          // Spread the best slots across different categories and measures.
          score: 80 - ci * 6 - mi * 8,
          format: m.format,
          currency: m.col.currency,
        })
        // Only worth saying when the leader clearly stands out from an even split.
        const top = data[0]
        if (m.agg === 'sum') {
          const whole = data.reduce((s, p) => s + p.value, 0)
          if (whole > 0 && top.label !== 'Other' && top.value / whole >= 1.5 / groups.size) {
            insights.push({
              text: `${top.label} accounts for ${pct(top.value, whole)}% of total ${m.col.name}.`,
              score: 75 - ci * 6 - mi * 8,
              chartId: id,
            })
          }
        } else if (top.value >= 1.2 * ([...groups.values()].reduce((s, v) => s + v, 0) / groups.size)) {
          insights.push({
            text: `${top.label} has the highest average ${m.col.name} (${formatValue(top.value, m.format, m.col.currency)}).`,
            score: 65 - ci * 6 - mi * 8,
            chartId: id,
          })
        }
      })
    }

    // Share of rows: a pie for a handful of groups, otherwise a bar of the most frequent.
    const few = c.counts.size <= MAX_PIE_SLICES
    const data = topN(c.counts, few ? MAX_PIE_SLICES : MAX_BARS, 'count')
    const id = `${few ? 'pie' : 'bar'}-${name}-count`
    charts.push({
      id, kind: few ? 'pie' : 'bar', x: name, agg: 'count', data,
      title: longList ? `Most frequent ${name}` : `Records by ${name}`,
      score: (primary ? 50 : 75) - ci * 5,
      format: 'number',
    })
    const top = data[0]
    if (!primary && top.label !== 'Other') {
      insights.push({
        text: `The most common ${name} is ${top.label} (${pct(top.value, rows.length)}% of records).`,
        score: 60 - ci * 5,
        chartId: id,
      })
    }
  })

  // ----- Distributions -----
  independent.slice(0, 3).forEach((m, i) => {
    const values = m.values.filter((v): v is number => v !== null)
    let min = Infinity, max = -Infinity
    for (const v of values) { if (v < min) min = v; if (v > max) max = v }
    if (min === max) return
    const bins = Math.min(20, Math.max(5, Math.ceil(Math.log2(values.length) + 1)))
    const width = (max - min) / bins
    const counts = new Array<number>(bins).fill(0)
    for (const v of values) counts[Math.min(bins - 1, Math.floor((v - min) / width))]++
    charts.push({
      id: `hist-${m.col.name}`, kind: 'histogram', x: m.col.name, agg: 'count',
      title: `Distribution of ${m.col.name}`,
      score: 40 - i * 5,
      format: 'number',
      data: counts.map((value, b) => ({
        label: `${formatValue(min + b * width, m.format, m.col.currency)}–${formatValue(min + (b + 1) * width, m.format, m.col.currency)}`,
        value,
      })),
    })
  })

  // ----- Relationships between measures -----
  related
    .sort((a, b) => Math.abs(b.r) - Math.abs(a.r))
    .slice(0, MAX_SCATTERS)
    .forEach(({ x, y, r, n }) => {
      const pairs: { x: number; y: number }[] = []
      const step = Math.max(1, Math.ceil(n / MAX_SCATTER_POINTS))
      let seen = 0
      x.values.forEach((xv, i) => {
        const yv = y.values[i]
        if (xv === null || yv === null) return
        if (seen++ % step === 0) pairs.push({ x: xv, y: yv })
      })
      const id = `scatter-${x.col.name}-${y.col.name}`
      charts.push({
        id, kind: 'scatter', x: x.col.name, y: y.col.name, r, data: pairs,
        title: `${y.col.name} vs ${x.col.name}`,
        score: 45 + Math.abs(r) * 30,
        format: y.format,
        currency: y.col.currency,
      })
      insights.push({
        text: `${x.col.name} and ${y.col.name} ${r > 0 ? 'tend to rise together' : 'move in opposite directions'} (correlation ${r.toFixed(2)}).`,
        score: 45 + Math.abs(r) * 30,
        chartId: id,
      })
    })

  // One note per group of calculated columns instead of a chart for each pair.
  const followers = new Map<Measure, Measure[]>()
  for (const [m, base] of lockstepWith) followers.set(base, [...(followers.get(base) ?? []), m])
  for (const [base, list] of followers) {
    const names = list.map((m) => m.col.name)
    insights.push({
      text: `${listing(names)} ${names.length > 1 ? 'move' : 'moves'} in lockstep with ${base.col.name}, so ${names.length > 1 ? 'they are' : 'it is'} probably calculated from it.`,
      score: 70, // explains why these columns are missing from the charts
    })
  }

  const kept = pickDiverse(charts, MAX_CHARTS, (c) => [`x:${c.x}`, c.y && `y:${c.y}`, `kind:${c.kind}`])
  const keptIds = new Set(kept.map((c) => c.id))
  const xOf = new Map(charts.map((c) => [c.id, c.x]))
  return {
    kpis,
    charts: kept,
    insights: pickDiverse(insights, MAX_INSIGHTS, (s) => [s.chartId && `x:${xOf.get(s.chartId)}`])
      // An insight may outlive its chart (cut by MAX_CHARTS); drop the dangling link, keep the text.
      .map((s) => (s.chartId && !keptIds.has(s.chartId) ? { ...s, chartId: undefined } : s)),
  }
}

// Greedy pick by score, where each item loses points for every already-picked item sharing a
// trait (same column, same measure, same chart type). Stops wide data filling every slot with
// one category or one kind of chart.
const PENALTY: Record<string, number> = { x: 15, y: 10, kind: 4 }

function pickDiverse<T extends { score: number }>(
  items: T[],
  limit: number,
  traits: (item: T) => (string | false | undefined)[]
): T[] {
  const pool = items.map((item) => ({ item, traits: traits(item).filter((t): t is string => !!t) }))
  const used = new Map<string, number>()
  const picked: T[] = []
  while (picked.length < limit && pool.length > 0) {
    let best = 0, bestScore = -Infinity
    pool.forEach((p, i) => {
      const s = p.item.score - p.traits.reduce((sum, t) => sum + (used.get(t) ?? 0) * PENALTY[t.split(':')[0]], 0)
      if (s > bestScore) { best = i; bestScore = s }
    })
    const [chosen] = pool.splice(best, 1)
    for (const t of chosen.traits) used.set(t, (used.get(t) ?? 0) + 1)
    picked.push(chosen.item)
  }
  return picked
}

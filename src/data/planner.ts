// The dashboard planner: looks at a cleaned dataset and decides which charts are worth showing.
//
// How it works, in four steps:
//   1. analyse()      gives every column a role: measure, dimension, time or flag.
//   2. candidates()   tries each chart template (doughnut, waterfall...) with the columns it
//                     needs. A template whose columns are missing is never tried.
//   3. BUILDERS       turn the rows into chart data, an insight and a "why shown" line; each
//                     result gets a score.
//   4. pickDiverse()  keeps the best 16, avoiding near-duplicates, grouped into sections.
//
// A chart keeps the names of the columns it was built from, so refreshChart() can rebuild it
// for a filtered set of rows (date range, category chips) without planning again.

import type { DataRow } from '../profiling'
import type { CleanedColumn, CleanedDataset } from './cleaning'
import { tokenize } from './parsers'
import { fyStartMonth, monthLabel, quarterName, timeOrder, timeRank, yearLabel } from './periods'
import { SUM_WORDS, nameHas } from './semantic'

// ---------- Types ----------

export type Agg = 'sum' | 'avg' | 'count'
export type ValueFormat = 'number' | 'money' | 'percent'
export type Role = 'measure' | 'dimension' | 'time' | 'flag' | 'ignored'
export type Period = 'day' | 'week' | 'month' | 'year'

export type ColumnRole = { name: string; role: Role; why: string }

export type Kpi = {
  id: string
  label: string
  value: number
  format: ValueFormat
  currency?: string
  detail?: string
  change?: number // % change between the two periods named in changeLabel
  changeLabel?: string // e.g. "Oct 2026 vs Sep 2026"
  measure?: MeasureRef // what the card adds up, so it can be worked out again for filtered rows
}

export type ChartKind =
  | 'stackedLine' | 'multiBar' | 'multiXAxisLine' | 'doughnut' | 'halfDoughnut'
  | 'line' | 'ranked' | 'waterfall' | 'heatmap' | 'scatter' | 'histogram' | 'completeness'

export type SectionName = 'Performance' | 'Composition' | 'Relationships' | 'Distribution and quality'

// A measure as a chart needs it: its column, how to add it up and how to print it.
export type MeasureRef = { name: string; agg: 'sum' | 'avg'; format: ValueFormat; currency?: string }

export type Series = { name: string; values: (number | null)[] }

export type ChartSpec = {
  id: string
  kind: ChartKind
  section: SectionName
  title: string
  insight: string // plain-English finding
  note?: string // caveat, e.g. a partly covered month
  score: number
  format: ValueFormat // how to print the values
  currency?: string
  by?: string // set when a quarter column was regrouped to fit the dates: 'Day', 'Week', 'Month'

  // The recipe: the columns this chart is built from.
  date?: string
  period?: Period
  measures: MeasureRef[]
  dims: string[]

  // The data, in a shape that maps straight onto ECharts.
  //   stackedLine, multiBar, multiXAxisLine: labels = x axis, one series per line or bar group
  //   doughnut, ranked, histogram, completeness: labels = slices or bars, one series
  //   halfDoughnut:   labels ['Actual', 'Target'], one series [actual, target]
  //   waterfall:      labels = steps, one series of signed changes; the LAST value is the total
  //   heatmap:        labels = x groups, one series per y group
  //   scatter:        points, plus r (correlation) and trend (the best-fit line)
  labels: string[]
  series: Series[]
  points?: [number, number][]
  r?: number
  trend?: { slope: number; intercept: number }
}

export type Section = { name: SectionName; charts: ChartSpec[] }

export type DashboardPlan = {
  roles: ColumnRole[]
  kpis: Kpi[]
  featured: ChartSpec[] // the few charts shown straight away: trend, drivers, then one more
  sections: Section[] // every other chart, shown on request
  notes: string[] // dataset-wide remarks, e.g. calculated columns
  timeline?: string // the date column trends use (and the date filter acts on)
}

// What the filter bar has picked. Empty fields mean "no filter".
export type RowFilter = {
  date?: string // date column to filter on
  from?: string // ISO day, inclusive
  to?: string // ISO day, inclusive
  dim?: string // category column for the chips
  keep?: string[] // chip values to keep
  search?: Search
}

// What the search box asks for: text in any cell, or in one column; contained in, or exactly equal to.
export type Search = { text: string; column?: string; exact?: boolean }

// Does this row match? (Not case-sensitive. An empty search matches everything.)
export function matchesSearch(row: Row, s: Search): boolean {
  const needle = s.text.trim().toLowerCase()
  if (!needle) return true
  const hit = (v: unknown) => {
    if (v === null || v === undefined) return false
    const t = String(v).toLowerCase()
    return s.exact ? t === needle : t.includes(needle)
  }
  return s.column ? hit(row[s.column]) : Object.values(row).some(hit)
}

// ---------- Tuning ----------

const MAX_CHARTS = 16
const MIN_CHART_SCORE = 35 // weaker candidates are dropped even if slots are free
const MAX_KPI_CARDS = 3
const MAX_SLICES = 6
const MAX_BAR_GROUPS = 8
const MAX_HEAT_GROUPS = 10
const MAX_SCATTER_POINTS = 500
const MIN_CORRELATION = 0.5
const LOCKSTEP_CORRELATION = 0.98 // above this a column is almost surely calculated from another
const NEAR_UNIQUE = 0.8 // a "category" with more distinct values than this share of rows is a label
const MIN_PAIRS = 8

// Numbers that are labels on a timeline or a list, never summed or averaged
const NOT_MEASURE_WORDS = ['year', 'yr', 'month', 'week', 'quarter', 'rank']
// Finance words used to find targets and the revenue → profit chain
const TARGET_WORDS = ['target', 'budget', 'goal', 'quota', 'plan', 'planned', 'forecast', 'max', 'capacity', 'limit']
const REVENUE_WORDS = ['revenue', 'sales', 'income', 'turnover', 'gross']
const COST_WORDS = ['cost', 'costs', 'cogs', 'expense', 'expenses', 'spend', 'opex', 'overhead']
const TAX_WORDS = ['tax', 'taxes', 'gst', 'vat']
const PROFIT_WORDS = ['profit', 'net', 'ebit', 'ebitda', 'earnings']

const SECTIONS: SectionName[] = ['Performance', 'Composition', 'Relationships', 'Distribution and quality']

const SECTION_OF: Record<ChartKind, SectionName> = {
  line: 'Performance', ranked: 'Composition',
  stackedLine: 'Performance', multiXAxisLine: 'Performance', multiBar: 'Performance', halfDoughnut: 'Performance', waterfall: 'Performance',
  doughnut: 'Composition', heatmap: 'Composition',
  scatter: 'Relationships',
  histogram: 'Distribution and quality', completeness: 'Distribution and quality',
}

// Starting score per template: the finance views an executive looks for first rank highest.
const BASE_SCORE: Record<ChartKind, number> = {
  line: 80, ranked: 78,
  halfDoughnut: 90, waterfall: 88, multiXAxisLine: 86, stackedLine: 82, multiBar: 76,
  doughnut: 74, heatmap: 64, scatter: 56, histogram: 44, completeness: 40,
}

// ---------- Small helpers ----------

type Row = DataRow

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null

function categoryKey(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  return String(v)
}

// Cleaned dates are ISO strings; this keeps just the day part.
const isoDay = (v: unknown): string | null =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
const pct = (part: number, whole: number) => Math.round((part / whole) * 100)
const pctChange = (from: number, to: number) => (from === 0 ? null : Math.round(((to - from) / Math.abs(from)) * 100))
const signed = (x: number) => `${x > 0 ? '+' : ''}${x}%`
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const aggWord = (agg: Agg) => (agg === 'sum' ? 'Total' : agg === 'avg' ? 'Average' : 'Count')

const listing = (names: string[]) =>
  names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

// "total Amount", "average Price" or "records"
const what = (m?: MeasureRef) => (m ? `${aggWord(m.agg).toLowerCase()} ${m.name}` : 'records')

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

export function formatValue(value: number, format: ValueFormat, currency?: string): string {
  const s = compact.format(value)
  if (format === 'percent') return `${s}%`
  if (format === 'money') return `${currency ?? ''}${s}`
  return s
}

const fmt = (v: number, m?: MeasureRef) => formatValue(v, m?.format ?? 'number', m?.currency)

// How much one group stands out from an even split: 0 = all equal, 1 = one group has it all.
const standout = (share: number, groups: number) => (groups < 2 ? 0 : clamp01((share - 1 / groups) / (1 - 1 / groups)))

// ---------- Column cache ----------
// Several charts read the same column. Each column is converted once per set of rows; a
// filtered set of rows is a new array, so it gets its own cache.

const caches = new WeakMap<Row[], Map<string, unknown>>()

function memo<T>(rows: Row[], key: string, make: () => T): T {
  let cache = caches.get(rows)
  if (!cache) caches.set(rows, (cache = new Map()))
  if (!cache.has(key)) cache.set(key, make())
  return cache.get(key) as T
}

const numbers = (rows: Row[], name: string) => memo(rows, `n:${name}`, () => rows.map((r) => num(r[name])))
const keysOf = (rows: Row[], name: string) => memo(rows, `k:${name}`, () => rows.map((r) => categoryKey(r[name])))
const daysOf = (rows: Row[], name: string) => memo(rows, `d:${name}`, () => rows.map((r) => isoDay(r[name])))

// ---------- Grouping ----------

// Turns a column of keys into small numbers (0, 1, 2...) once, so grouping becomes a fast loop
// over numbers instead of string lookups. Cached by the array itself.
const encoded = new WeakMap<(string | null)[], { codes: Int32Array; names: string[] }>()

function encode(keys: (string | null)[]) {
  let e = encoded.get(keys)
  if (!e) {
    const index = new Map<string, number>()
    const names: string[] = []
    const codes = new Int32Array(keys.length)
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]
      if (k === null) { codes[i] = -1; continue }
      let c = index.get(k)
      if (c === undefined) { c = names.length; index.set(k, c); names.push(k) }
      codes[i] = c
    }
    encoded.set(keys, (e = { codes, names }))
  }
  return e
}

// Groups rows by key and aggregates a measure (or counts rows when values is null).
function group(keys: (string | null)[], values: (number | null)[] | null, agg: Agg): Map<string, number> {
  const { codes, names } = encode(keys)
  const sum = new Float64Array(names.length)
  const n = new Float64Array(names.length)
  for (let i = 0; i < codes.length; i++) {
    const c = codes[i]
    const v = values ? values[i] : 1
    if (c < 0 || v === null) continue
    sum[c] += v
    n[c]++
  }
  const out = new Map<string, number>()
  names.forEach((name, c) => { if (n[c] > 0) out.set(name, agg === 'avg' ? sum[c] / n[c] : sum[c]) })
  return out
}

// Same, by two keys at once: result.get(a).get(b)
function group2(a: (string | null)[], b: (string | null)[], values: (number | null)[] | null, agg: Agg) {
  const ea = encode(a), eb = encode(b)
  const width = eb.names.length
  const sum = new Map<number, number>() // key = codeA * width + codeB
  const n = new Map<number, number>()
  for (let i = 0; i < ea.codes.length; i++) {
    const x = ea.codes[i], y = eb.codes[i]
    const v = values ? values[i] : 1
    if (x < 0 || y < 0 || v === null) continue
    const k = x * width + y
    sum.set(k, (sum.get(k) ?? 0) + v)
    n.set(k, (n.get(k) ?? 0) + 1)
  }
  const out = new Map<string, Map<string, number>>()
  for (const [k, s] of sum) {
    const x = ea.names[Math.floor(k / width)], y = eb.names[k % width]
    if (!out.has(x)) out.set(x, new Map())
    out.get(x)!.set(y, agg === 'avg' ? s / n.get(k)! : s)
  }
  return out
}

// Group names, biggest value first (ties by name, so the order never changes between runs).
const ranked = (map: Map<string, number>) =>
  [...map].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k]) => k)

const sumOf = (map: Map<string, number>) => [...map.values()].reduce((s, v) => s + v, 0)

// The groups a chart shows, in display order: periods run oldest to newest and keep the latest,
// anything else is biggest first.
const shownGroups = (map: Map<string, number>, limit = Infinity) =>
  timeOrder([...map.keys()])?.slice(-limit) ?? ranked(map).slice(0, limit)

// The top groups, with the rest folded into "Other" so slices still add up to the total.
// Periods fold the oldest ones into "Earlier" instead, kept at the start.
function topWithOther(map: Map<string, number>, limit: number) {
  const time = timeOrder([...map.keys()])
  if (time) {
    const kept = time.length <= limit ? time : time.slice(-(limit - 1))
    const bars = kept.map((label) => ({ label, value: map.get(label)! }))
    const older = time.slice(0, time.length - kept.length).reduce((s, k) => s + map.get(k)!, 0)
    return kept.length < time.length ? [{ label: 'Earlier', value: older }, ...bars] : bars
  }
  const names = ranked(map)
  if (names.length <= limit) return names.map((label) => ({ label, value: map.get(label)! }))
  const top = names.slice(0, limit - 1).map((label) => ({ label, value: map.get(label)! }))
  const rest = names.slice(limit - 1).reduce((s, k) => s + map.get(k)!, 0)
  return [...top, { label: 'Other', value: rest }]
}

// Total or average of one column.
function total(values: (number | null)[], agg: 'sum' | 'avg'): number {
  let s = 0, n = 0
  for (const v of values) if (v !== null) { s += v; n++ }
  return agg === 'sum' ? s : n ? s / n : 0
}

// Correlation (r) and the best-fit line y = slope * x + intercept.
function fit(a: (number | null)[], b: (number | null)[]) {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i]
    if (x === null || y === null) continue
    n++; sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y
  }
  const vx = n * saa - sa * sa, vy = n * sbb - sb * sb
  const r = n < 2 || vx <= 0 || vy <= 0 ? 0 : (n * sab - sa * sb) / Math.sqrt(vx * vy)
  const slope = vx > 0 ? (n * sab - sa * sb) / vx : 0
  return { n, r, slope, intercept: n ? (sb - slope * sa) / n : 0 }
}

// ---------- Time periods ----------

const DAY = 86_400_000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad2 = (n: number) => String(n).padStart(2, '0')

// Daily for a fortnight, weekly up to three months, monthly up to three years, then yearly.
function periodFor(spanDays: number): Period {
  if (spanDays > 3 * 365) return 'year'
  if (spanDays > 90) return 'month'
  if (spanDays > 14) return 'week'
  return 'day'
}

// "2024", "2024-03", the Monday of the week ("2024-03-11"), or the day itself.
function periodKey(iso: string, p: Period): string {
  if (p === 'year') return iso.slice(0, 4)
  if (p === 'month') return iso.slice(0, 7)
  if (p === 'day') return iso
  const t = Date.parse(iso)
  return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10)
}

// First and last day (UTC ms) of the period a key names.
function periodBounds(key: string, p: Period): [number, number] {
  const y = Number(key.slice(0, 4))
  if (p === 'year') return [Date.UTC(y, 0, 1), Date.UTC(y, 11, 31)]
  if (p === 'month') {
    const m = Number(key.slice(5, 7))
    return [Date.UTC(y, m - 1, 1), Date.UTC(y, m, 0)]
  }
  const t = Date.parse(key)
  return [t, p === 'week' ? t + 6 * DAY : t]
}

const SLACK_DAYS: Record<Period, number> = { day: 0, week: 1, month: 7, year: 31 }

type Timeline = {
  keys: (string | null)[] // period of each row
  labels: string[] // all periods, oldest first
  whole: string[] // periods fully covered by the data (safe to compare)
  note?: string
}

const periodName = (key: string, p: Period) =>
  p === 'month' ? monthLabel(key) : p === 'week' ? `week of ${key}` : key

// Splits a date column into periods and finds the partly covered ones at either end.
// shortcut: assumes rows are spread through the period; a dataset with one row per month on the
// 1st reads every last month as partial. Upgrade to a cadence check if that shows up.
function timeline(rows: Row[], date: string, period: Period): Timeline | null {
  return memo(rows, `t:${date}:${period}`, () => {
    const days = daysOf(rows, date)
    let min: string | null = null, max: string | null = null
    for (const d of days) {
      if (d === null) continue
      if (min === null || d < min) min = d
      if (max === null || d > max) max = d
    }
    if (min === null || max === null) return null
    const keys = days.map((d) => (d === null ? null : periodKey(d, period)))
    const labels = [...new Set(keys.filter((k): k is string => k !== null))].sort()
    const slack = SLACK_DAYS[period] * DAY
    const partial: string[] = []
    if (slack > 0 && Date.parse(min) - periodBounds(labels[0], period)[0] > slack) partial.push(labels[0])
    const last = labels[labels.length - 1]
    if (slack > 0 && periodBounds(last, period)[1] - Date.parse(max) > slack && !partial.includes(last)) partial.push(last)
    return {
      keys,
      labels,
      whole: labels.filter((l) => !partial.includes(l)),
      note: partial.length ? `${listing(partial.map((k) => periodName(k, period)))} ${partial.length > 1 ? 'are' : 'is'} only partly covered by the data.` : undefined,
    }
  })
}

// ---------- Chart builders ----------
// One function per template. Each returns null when the rows don't hold enough data for it.

type Recipe = Pick<ChartSpec, 'kind' | 'date' | 'period' | 'measures' | 'dims'>

type Built = Pick<ChartSpec, 'title' | 'insight' | 'note' | 'labels' | 'series' | 'points' | 'r' | 'trend'> & {
  format?: ValueFormat // when the values are not in the measure's own format
  signal: number // 0-1: how much the chart has to say (spread, correlation...)
  groups?: number // how many groups it compares
  by?: string
}

type Builder = (rows: Row[], r: Recipe) => Built | null

// Date + measure + category with 3 to 6 groups: one stacked line per group.
const stackedLine: Builder = (rows, r) => {
  const m = r.measures[0] as MeasureRef | undefined
  const dim = r.dims[0]
  const tl = timeline(rows, r.date!, r.period!)
  if (!tl || tl.labels.length < 2) return null
  const agg: Agg = m ? m.agg : 'count'
  const values = m ? numbers(rows, m.name) : null
  const keys = keysOf(rows, dim)
  const totals = group(keys, values, agg)
  const groups = shownGroups(totals)
  const leader = ranked(totals)[0]
  if (groups.length < 3 || groups.length > MAX_SLICES) return null
  const cells = group2(tl.keys, keys, values, agg)

  const share = totals.get(leader)! / (sumOf(totals) || 1)
  let insight = `${leader} accounts for the largest share of ${what(m)} (${Math.round(share * 100)}%).`
  // Fastest grower between the first and last whole periods.
  if (tl.whole.length >= 2) {
    const a = tl.whole[0], b = tl.whole[tl.whole.length - 1]
    let best: { g: string; c: number } | null = null
    for (const g of groups) {
      const c = pctChange(cells.get(a)?.get(g) ?? 0, cells.get(b)?.get(g) ?? 0)
      if (c !== null && (!best || c > best.c)) best = { g, c }
    }
    if (best && best.c > 0) insight += ` ${best.g} grew fastest (${signed(best.c)} from ${periodName(a, r.period!)} to ${periodName(b, r.period!)}).`
  }
  return {
    title: `${cap(what(m))} by ${dim} over time`,
    insight,
    note: tl.note,
    labels: tl.labels,
    series: groups.map((g) => ({ name: g, values: tl.labels.map((p) => cells.get(p)?.get(g) ?? 0) })),
    signal: standout(share, groups.length),
    groups: groups.length,
  }
}

// Date + measure across two calendar years: Jan-Dec of last year against this year.
const multiXAxisLine: Builder = (rows, r) => {
  const m = r.measures[0]
  const tl = timeline(rows, r.date!, 'month')
  if (!tl) return null
  const years = [...new Set(tl.labels.map((l) => l.slice(0, 4)))]
  if (years.length < 2) return null
  const [prev, cur] = years.slice(-2)
  const byMonth = group(tl.keys, numbers(rows, m.name), m.agg)
  // Compare only months that are whole in both years.
  const whole = new Set(tl.whole)
  const common = MONTHS.map((_, i) => pad2(i + 1)).filter((mm) => whole.has(`${prev}-${mm}`) && whole.has(`${cur}-${mm}`))
  if (common.length < 3) return null
  const sumYear = (y: string) => common.reduce((s, mm) => s + (byMonth.get(`${y}-${mm}`) ?? 0), 0)
  const c = pctChange(sumYear(prev), sumYear(cur))
  return {
    title: `How is ${what(m)} changing, ${cur} vs ${prev}?`,
    insight: c === null
      ? `Compares ${what(m)} month by month in ${prev} and ${cur}.`
      : `Over the ${common.length} months covered in both years, ${what(m)} in ${cur} is ${Math.abs(c)}% ${c >= 0 ? 'above' : 'below'} ${prev}.`,
    note: tl.note,
    labels: MONTHS,
    series: [prev, cur].map((y) => ({ name: y, values: MONTHS.map((_, i) => byMonth.get(`${y}-${pad2(i + 1)}`) ?? null) })),
    signal: clamp01(Math.abs(c ?? 0) / 50),
  }
}

// One monthly (or weekly, daily, yearly) line, for data without two years to compare.
const line: Builder = (rows, r) => {
  const m = r.measures[0]
  const tl = timeline(rows, r.date!, r.period!)
  if (!tl || tl.labels.length < 2) return null
  const by = group(tl.keys, numbers(rows, m.name), m.agg)
  const a = tl.whole[0], b = tl.whole[tl.whole.length - 1]
  const c = a === b ? null : pctChange(by.get(a) ?? 0, by.get(b) ?? 0)
  return {
    title: `How is ${what(m)} changing?`,
    insight: c === null
      ? `${cap(what(m))} for each ${r.period} in the data.`
      : `${cap(what(m))} went from ${fmt(by.get(a) ?? 0, m)} in ${periodName(a, r.period!)} to ${fmt(by.get(b) ?? 0, m)} in ${periodName(b, r.period!)} (${signed(c)}).`,
    note: tl.note,
    labels: tl.labels,
    series: [{ name: m.name, values: tl.labels.map((l) => by.get(l) ?? null) }],
    signal: clamp01(Math.abs(c ?? 0) / 50),
  }
}

// Which groups contribute the most: sorted bars, the largest 8 (totals fold the rest into "Other").
const rankedBars: Builder = (rows, r) => {
  const m = r.measures[0]
  const dim = r.dims[0]
  const totals = group(keysOf(rows, dim), numbers(rows, m.name), m.agg)
  if (totals.size < 2) return null
  const adds = m.agg === 'sum'
  const bars = adds
    ? topWithOther(totals, MAX_BAR_GROUPS + 1)
    : shownGroups(totals, MAX_BAR_GROUPS).map((label) => ({ label, value: totals.get(label)! }))
  const leader = ranked(totals)[0]
  const top = { label: leader, value: totals.get(leader)! }
  const whole = sumOf(totals)
  const share = adds && whole > 0 && [...totals.values()].every((v) => v >= 0) ? `, ${pct(top.value, whole)}% of the total` : ''
  return {
    title: adds ? `Which ${dim} contributes the most ${m.name}?` : `Which ${dim} has the highest ${what(m)}?`,
    insight: `${top.label} is highest with ${fmt(top.value, m)}${share}.`,
    labels: bars.map((b) => b.label),
    series: [{ name: m.name, values: bars.map((b) => b.value) }],
    signal: 0.8,
    groups: totals.size,
  }
}

// Measure + category, with bars side by side for either two periods or two measures.
const multiBar: Builder = (rows, r) => {
  const dim = r.dims[0]
  const keys = keysOf(rows, dim)

  if (r.date) {
    // The last two whole periods, e.g. 2024-11 vs 2024-12.
    const m = r.measures[0]
    const tl = timeline(rows, r.date, r.period!)
    if (!tl || tl.whole.length < 2) return null
    // Quarters inside one month would be one bar and three gaps: group the month itself instead.
    if (isQuarterColumn(rows, dim)) {
      const [from, to] = periodBounds(tl.whole[tl.whole.length - 1], r.period!).map(isoOf)
      return overRange(rows, r, r.date, { from, to }, { from, to })
    }
    const [prev, cur] = tl.whole.slice(-2)
    const [was, now] = [prev, cur].map((k) => periodName(k, r.period!))
    const values = numbers(rows, m.name)
    const all = group(keys, values, m.agg)
    const groups = shownGroups(all, MAX_BAR_GROUPS)
    if (groups.length < 2) return null
    const cells = group2(tl.keys, keys, values, m.agg)
    // The group that moved the most in absolute terms (percentages jump on tiny bases).
    const at = (p: string, g: string) => cells.get(p)?.get(g) ?? 0
    let best = groups[0]
    for (const g of groups) {
      if (Math.abs(at(cur, g) - at(prev, g)) > Math.abs(at(cur, best) - at(prev, best))) best = g
    }
    const diff = at(cur, best) - at(prev, best)
    const sumAt = (p: string) => groups.reduce((s, g) => s + at(p, g), 0)
    const overall = pctChange(sumAt(prev), sumAt(cur))
    return {
      title: `${cap(what(m))} by ${all.size > groups.length ? `${timeOrder(groups) ? 'latest' : 'top'} ${groups.length} ` : ''}${dim}: ${now} vs ${was}`,
      insight: diff !== 0
        ? `${best} moved the most: ${what(m)} ${diff > 0 ? 'rose' : 'fell'} from ${fmt(at(prev, best), m)} in ${was} to ${fmt(at(cur, best), m)} in ${now}.`
        : `Compares ${what(m)} in ${was} and ${now} for each ${dim}.`,
      labels: groups,
      series: [prev, cur].map((p) => ({ name: periodName(p, r.period!), values: groups.map((g) => at(p, g)) })),
      signal: clamp01(Math.abs(overall ?? 0) / 50),
      groups: all.size,
    }
  }

  // Two measures for each group.
  const [a, b] = r.measures
  const ga = group(keys, numbers(rows, a.name), a.agg)
  const gb = group(keys, numbers(rows, b.name), b.agg)
  const groups = shownGroups(ga, MAX_BAR_GROUPS)
  if (groups.length < 2) return null
  const leader = (by: Map<string, number>) => ranked(new Map(groups.map((g) => [g, by.get(g) ?? 0])))[0]
  const leaderA = leader(ga), leaderB = leader(gb)
  return {
    title: `${a.name} and ${b.name} by ${ga.size > groups.length ? `${timeOrder(groups) ? 'latest' : 'top'} ${groups.length} ` : ''}${dim}`,
    insight: leaderB === leaderA
      ? `${leaderA} leads on both ${what(a)} and ${what(b)}.`
      : `${leaderA} leads on ${what(a)}, but ${leaderB} leads on ${what(b)}.`,
    labels: groups,
    series: [
      { name: a.name, values: groups.map((g) => ga.get(g) ?? 0) },
      { name: b.name, values: groups.map((g) => gb.get(g) ?? 0) },
    ],
    signal: leaderB === leaderA ? 0.4 : 0.7,
    groups: ga.size,
  }
}

// ---------- Quarter columns follow the date range ----------

// A column of quarter names ("Q1 FY25", "Q3 2024").
const isQuarterColumn = (rows: Row[], dim: string) =>
  memo(rows, `q:${dim}`, () => {
    const names = encode(keysOf(rows, dim)).names
    return names.length > 0 && names.every((n) => /\bq[1-4]\b/i.test(n) && timeRank(n) !== null)
  })

type Dates = { from: string; to: string }
type Grain = 'Day' | 'Week' | 'Month' | 'Quarter'

const monthIndex = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1
const daysIn = ({ from, to }: Dates) => (Date.parse(to) - Date.parse(from)) / DAY + 1
const isWholeMonths = ({ from, to }: Dates) => from.endsWith('-01') && isoOf(Date.parse(to) + DAY).endsWith('-01')

// Days under a fortnight, weeks up to a month, months up to half a year. Quarters only for a longer
// range that holds at least two whole ones.
function grainFor(range: Dates): Grain {
  const days = daysIn(range)
  if (days < 14) return 'Day'
  if (days <= 31) return 'Week'
  const first = monthIndex(range.from) + (range.from.endsWith('-01') ? 0 : 1)
  const last = monthIndex(isoOf(Date.parse(range.to) + DAY)) // the month after the last whole one
  const shift = fyStartMonth() - 1 // financial quarters start in the FY's first month
  const quarters = Math.floor((last - shift) / 3) - Math.ceil((first - shift) / 3)
  return monthIndex(range.to) - monthIndex(range.from) < 6 || quarters < 2 ? 'Month' : 'Quarter'
}

function rangeName(range: Dates): string {
  const { from, to } = range
  if (!isWholeMonths(range)) return `${from} to ${to}`
  const months = monthIndex(to) - monthIndex(from) + 1
  if (months === 1) return monthLabel(from)
  if (months === 12) return yearLabel(Number(from.slice(0, 4)), from.slice(5, 7) === '01' ? 'year' : 'fy')
  return `${monthLabel(from)} – ${monthLabel(to)}`
}

// A bar chart over the selected dates (`picked`), grouped to fit the part of them the file covers
// (`shown`). With one measure, the period of the same length before is drawn behind it.
function overRange(rows: Row[], r: Recipe, date: string, picked: Dates, shown: Dates): Built | null {
  const grain = grainFor(shown)
  const start = Date.parse(shown.from)
  const labelOf = (iso: string) => {
    if (grain === 'Quarter') return quarterName(iso)
    if (grain === 'Month') return monthLabel(iso)
    const t = Date.parse(iso)
    const d = new Date(grain === 'Day' ? t : t - ((t - start) % (7 * DAY))) // weeks count from the first day
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
  }
  const order: string[] = []
  for (let t = start; t <= Date.parse(shown.to); t += DAY) {
    const label = labelOf(isoOf(t))
    if (order[order.length - 1] !== label) order.push(label)
  }

  const days = daysOf(rows, date)
  const now = days.map((d) => (d === null || d < shown.from || d > shown.to ? null : labelOf(d)))
  const dim = grain === 'Quarter' ? r.dims[0] : grain
  const by = grain === 'Quarter' ? undefined : grain
  const named = (g: string) => (grain === 'Week' ? `The week of ${g}` : g)
  const [a, b] = r.measures
  const ga = group(now, numbers(rows, a.name), a.agg)
  const groups = order.filter((g) => ga.has(g))
  if (groups.length < 2) return null
  const series = (name: string, of: Map<string, number>) => ({ name, values: groups.map((g) => of.get(g) ?? 0) })
  const lead = (of: Map<string, number>) => ranked(new Map(groups.map((g) => [g, of.get(g) ?? 0])))[0]
  const period = rangeName(picked)

  if (!r.date) {
    const gb = group(now, numbers(rows, b.name), b.agg)
    const leadA = lead(ga), leadB = lead(gb)
    return {
      title: `${a.name} and ${b.name} by ${dim}: ${period}`,
      insight: leadA === leadB
        ? `${named(leadA)} leads on both ${what(a)} and ${what(b)} in ${period}.`
        : `${named(leadA)} leads on ${what(a)} in ${period}, but ${named(leadB).replace(/^The/, 'the')} leads on ${what(b)}.`,
      labels: groups,
      series: [series(a.name, ga), series(b.name, gb)],
      signal: leadA === leadB ? 0.4 : 0.7,
      groups: groups.length,
      by,
    }
  }

  // The period before: whole months step back by months, anything else by its number of days.
  const months = isWholeMonths(picked) ? monthIndex(picked.to) - monthIndex(picked.from) + 1 : 0
  const length = daysIn(picked)
  const y = Number(picked.from.slice(0, 4)), m = Number(picked.from.slice(5, 7)) - 1
  const before: Dates = {
    from: months ? isoOf(Date.UTC(y, m - months, 1)) : isoOf(Date.parse(picked.from) - length * DAY),
    to: isoOf(Date.parse(picked.from) - DAY),
  }
  // A day of the earlier period, moved onto the matching day of the picked one.
  const moved = (iso: string) => {
    if (!months) return isoOf(Date.parse(iso) + length * DAY)
    const yy = Number(iso.slice(0, 4)), mm = Number(iso.slice(5, 7)) - 1 + months
    return isoOf(Date.UTC(yy, mm, Math.min(Number(iso.slice(8, 10)), new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate())))
  }
  const first = days.reduce<string | null>((min, d) => (d !== null && (min === null || d < min) ? d : min), null)
  const covered = first !== null && Date.parse(first) <= Date.parse(before.from) + SLACK_DAYS.month * DAY
  const was = covered
    ? group(days.map((d) => (d === null || d < before.from || d > before.to ? null : labelOf(moved(d)))), numbers(rows, a.name), a.agg)
    : new Map<string, number>()
  const compare = groups.some((g) => was.has(g))
  const then = rangeName(before)
  const diff = (g: string) => (ga.get(g) ?? 0) - (was.get(g) ?? 0)
  // A group with no counterpart (29–31 Mar against February) is left out, not counted as zero.
  const best = compare ? groups.filter((g) => was.has(g)).reduce((x, g) => (Math.abs(diff(g)) > Math.abs(diff(x)) ? g : x)) : lead(ga)
  const total = (of: Map<string, number>) => groups.reduce((s, g) => s + (of.get(g) ?? 0), 0)
  return {
    title: `${cap(what(a))} by ${dim}: ${period}${compare ? ` vs ${then}` : ''}`,
    insight: compare
      ? `${named(best)} moved the most: ${what(a)} was ${fmt(ga.get(best) ?? 0, a)}, against ${fmt(was.get(best) ?? 0, a)} for the matching ${(by ?? 'quarter').toLowerCase()} in ${then}.`
      : `${named(best)} has the highest ${what(a)} in ${period} (${fmt(ga.get(best)!, a)}).`,
    labels: groups,
    series: compare ? [{ name: then, values: groups.map((g) => was.get(g) ?? null) }, series(period, ga)] : [series(period, ga)],
    signal: compare ? clamp01(Math.abs(pctChange(total(was), total(ga)) ?? 0) / 50) : 0.3,
    groups: groups.length,
    by,
  }
}

// What a picked date range does to a chart grouped by a quarter column: undefined when it does
// nothing, null when the chart should not be drawn.
function forRange(spec: ChartSpec, all: Row[], filter: RowFilter): Built | null | undefined {
  const { date, from, to } = filter
  if (!date || (!from && !to) || !isRanged(spec, all)) return undefined
  const rows = filterRows(all, { ...filter, from: undefined, to: undefined })
  const days = daysOf(all, date).filter((d): d is string => d !== null).sort()
  const first = days[0], last = days[days.length - 1]
  const picked = { from: from ?? first, to: to ?? last }
  const shown = { from: picked.from > first ? picked.from : first, to: picked.to < last ? picked.to : last }
  if (shown.from > shown.to) return null
  if (spec.kind === 'multiBar') return overRange(rows, spec, date, picked, shown)
  // Other templates keep the column, so they only make sense when quarters do.
  return grainFor(shown) === 'Quarter' ? undefined : null
}

// Is this chart grouped by a quarter column?
export const isRanged = (spec: ChartSpec, rows: Row[]) =>
  spec.kind !== 'completeness' && spec.dims.some((d) => isQuarterColumn(rows, d))

// A total (or the row count) split by a category: at most 6 slices, the rest in "Other".
const doughnut: Builder = (rows, r) => {
  const m = r.measures[0] as MeasureRef | undefined
  const dim = r.dims[0]
  const totals = group(keysOf(rows, dim), m ? numbers(rows, m.name) : null, m ? 'sum' : 'count')
  if (totals.size < 2) return null
  const whole = sumOf(totals)
  if (whole <= 0) return null
  const slices = topWithOther(totals, MAX_SLICES)
  const lead = ranked(totals)[0]
  const top3 = ranked(totals).slice(0, 3).reduce((s, k) => s + totals.get(k)!, 0)
  return {
    title: `Share of ${what(m)} by ${dim}`,
    insight: `${lead} makes up ${pct(totals.get(lead)!, whole)}% of ${what(m)}.` +
      (totals.size > 3 ? ` The top 3 together make up ${pct(top3, whole)}%.` : ''),
    labels: slices.map((s) => s.label),
    series: [{ name: m?.name ?? 'Records', values: slices.map((s) => s.value) }],
    signal: standout(totals.get(lead)! / whole, totals.size),
    groups: totals.size,
  }
}

// A value against its target, budget or maximum.
const halfDoughnut: Builder = (rows, r) => {
  const [v, t] = r.measures
  const actual = total(numbers(rows, v.name), v.agg)
  // Added up or averaged the same way as the value: a total against an average means nothing.
  const target = total(numbers(rows, t.name), v.agg)
  if (target <= 0) return null
  return {
    title: `${v.name} against ${t.name}`,
    insight: `${v.name} reached ${pct(actual, target)}% of ${t.name} (${fmt(actual, v)} of ${fmt(target, t)}).`,
    labels: ['Actual', 'Target'],
    series: [{ name: v.name, values: [actual, target] }],
    signal: 0.8,
  }
}

// Revenue minus costs and tax, ending at profit. measures = [revenue, ...deductions, profit?]
const waterfall: Builder = (rows, r) => {
  const [rev, ...rest] = r.measures
  const last = rest[rest.length - 1] as MeasureRef | undefined
  const profit = last && nameHas(last.name, PROFIT_WORDS) ? last : undefined
  const deductions = profit ? rest.slice(0, -1) : rest
  const sum = (m: MeasureRef) => total(numbers(rows, m.name), 'sum')
  const revenue = sum(rev)
  if (revenue <= 0 || deductions.length === 0) return null
  const cuts = deductions.map((m) => ({ name: m.name, value: sum(m) }))
  const taken = cuts.reduce((s, c) => s + c.value, 0)
  const left = revenue - taken
  const end = profit ? sum(profit) : left
  const endName = profit?.name ?? 'Remaining'

  const labels = [rev.name, ...cuts.map((c) => c.name)]
  const values = [revenue, ...cuts.map((c) => -c.value)]
  // Profit columns often include items the file doesn't list (interest, one-offs...).
  if (profit && Math.abs(end - left) > revenue * 0.005) {
    labels.push('Other items')
    values.push(end - left)
  }
  labels.push(endName)
  values.push(end)
  const names = cuts.map((c) => c.name)
  return {
    title: `Where does ${rev.name} go?`,
    insight: `${listing(names)} ${names.length > 1 ? 'take' : 'takes'} ${pct(taken, revenue)}% of ${rev.name}, leaving ${pct(end, revenue)}% as ${profit?.name ?? 'what remains'}.`,
    labels,
    series: [{ name: 'Change', values }],
    signal: 0.8,
  }
}

// Two categories and a measure (or the row count): one cell per pair of groups.
const heatmap: Builder = (rows, r) => {
  const m = r.measures[0] as MeasureRef | undefined
  const [dx, dy] = r.dims
  const agg: Agg = m ? m.agg : 'count'
  const values = m ? numbers(rows, m.name) : null
  const kx = keysOf(rows, dx), ky = keysOf(rows, dy)
  const gx = shownGroups(group(kx, values, agg), MAX_HEAT_GROUPS)
  const gy = shownGroups(group(ky, values, agg), MAX_HEAT_GROUPS)
  if (gx.length < 2 || gy.length < 2) return null
  const cells = group2(ky, kx, values, agg)
  const series = gy.map((y) => ({ name: y, values: gx.map((x) => cells.get(y)?.get(x) ?? null) }))

  let best = { x: gx[0], y: gy[0], v: -Infinity }
  const all: number[] = []
  for (const s of series) {
    s.values.forEach((v, i) => {
      if (v === null) return
      all.push(v)
      if (v > best.v) best = { x: gx[i], y: s.name, v }
    })
  }
  if (all.length < 2) return null
  const mean = all.reduce((s, v) => s + v, 0) / all.length
  const sd = Math.sqrt(all.reduce((s, v) => s + (v - mean) ** 2, 0) / all.length)
  return {
    title: `${cap(what(m))} by ${dx} and ${dy}`,
    insight: `${best.x} × ${best.y} has the highest ${what(m)} (${fmt(best.v, m)}).`,
    labels: gx,
    series,
    signal: mean ? clamp01(sd / Math.abs(mean)) : 0,
    groups: gx.length,
  }
}

// Two measures as points, with the best-fit line and the correlation.
const scatter: Builder = (rows, r) => {
  const [xm, ym] = r.measures
  const xs = numbers(rows, xm.name), ys = numbers(rows, ym.name)
  const f = fit(xs, ys)
  if (f.n < MIN_PAIRS) return null
  // Evenly spaced sample, so a 500k-row file still draws quickly.
  const step = Math.max(1, Math.ceil(f.n / MAX_SCATTER_POINTS))
  const points: [number, number][] = []
  let seen = 0
  xs.forEach((x, i) => {
    const y = ys[i]
    if (x === null || y === null) return
    if (seen++ % step === 0) points.push([x, y])
  })
  const rText = f.r.toFixed(2)
  return {
    title: `${ym.name} vs ${xm.name}`,
    insight: `${xm.name} and ${ym.name} ${f.r > 0 ? 'tend to rise together' : 'move in opposite directions'} (r = ${rText}). ` +
      `Each extra 1 of ${xm.name} goes with about ${fmt(Math.abs(f.slope), ym)} ${f.slope > 0 ? 'more' : 'less'} ${ym.name}.`,
    labels: [],
    series: [],
    points,
    r: f.r,
    trend: { slope: f.slope, intercept: f.intercept },
    signal: Math.abs(f.r),
  }
}

// How one measure's values are spread (Sturges bins, 5 to 20).
const histogram: Builder = (rows, r) => {
  const m = r.measures[0]
  const values = numbers(rows, m.name).filter((v): v is number => v !== null)
  let min = Infinity, max = -Infinity
  for (const v of values) { if (v < min) min = v; if (v > max) max = v }
  if (values.length < 2 || min === max) return null
  const bins = Math.min(20, Math.max(5, Math.ceil(Math.log2(values.length) + 1)))
  const width = (max - min) / bins
  const counts = new Array<number>(bins).fill(0)
  for (const v of values) counts[Math.min(bins - 1, Math.floor((v - min) / width))]++
  const labels = counts.map((_, b) => `${fmt(min + b * width, m)}–${fmt(min + (b + 1) * width, m)}`)
  const top = counts.indexOf(Math.max(...counts))
  return {
    title: `Distribution of ${m.name}`,
    insight: `The most common range for ${m.name} is ${labels[top]} (${pct(counts[top], values.length)}% of values).`,
    labels,
    series: [{ name: 'Rows', values: counts }],
    format: 'number',
    signal: 0.3,
  }
}

// Share of empty cells per column (dims = every column name).
const completeness: Builder = (rows, r) => {
  if (rows.length === 0) return null
  const gaps = r.dims
    .map((name) => {
      let missing = 0
      for (const row of rows) {
        const v = row[name]
        if (v === null || v === undefined || v === '') missing++
      }
      return { name, share: missing / rows.length }
    })
    .filter((g) => g.share > 0)
    .sort((a, b) => b.share - a.share || (a.name < b.name ? -1 : 1))
  if (gaps.length === 0) return null
  const share = (g: { share: number }) => Math.round(g.share * 1000) / 10 // one decimal
  const others = gaps.length - 1
  return {
    title: 'Missing values by column',
    insight: `${gaps[0].name} is missing in ${share(gaps[0])}% of rows` +
      (others ? `; ${others} other ${others > 1 ? 'columns also have' : 'column also has'} gaps.` : '.'),
    labels: gaps.map((g) => g.name),
    series: [{ name: 'Missing', values: gaps.map(share) }],
    format: 'percent',
    signal: clamp01(gaps[0].share * 5),
  }
}

const BUILDERS: Record<ChartKind, Builder> = {
  stackedLine, multiBar, multiXAxisLine, line, ranked: rankedBars, doughnut, halfDoughnut,
  waterfall, heatmap, scatter, histogram, completeness,
}

// ---------- Step 1: column roles ----------

type Measure = { ref: MeasureRef; values: (number | null)[] }
type Dim = { name: string; groups: number }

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

const IGNORED_WHY: Partial<Record<CleanedColumn['kind'], string>> = {
  ID: 'An identifier: every row has its own value.',
  Text: 'Free text, not a grouping.',
  Constant: 'The same value in every row.',
  Empty: 'No values.',
}

function analyse(dataset: CleanedDataset) {
  const { rows, columns } = dataset
  const roles: ColumnRole[] = []
  const notes: string[] = []

  // Measures: numbers worth adding up or averaging. Totals of money first, then other totals,
  // then averages; ties keep file order.
  const measures: Measure[] = columns
    .filter((c) => c.kind === 'Number' && !nameHas(c.name, NOT_MEASURE_WORDS))
    .map((col) => {
      const format = formatOf(col)
      const ref: MeasureRef = { name: col.name, agg: aggOf(col, format), format, currency: col.currency }
      return { ref, values: numbers(rows, col.name) }
    })
    .filter((m) => m.values.filter((v) => v !== null).length >= 2)
    .map((m, i) => ({ m, w: (m.ref.agg === 'sum' ? 2 : 0) + (m.ref.format === 'money' ? 1 : 0), i }))
    .sort((a, b) => b.w - a.w || a.i - b.i)
    .map(({ m }) => m)

  // A measure in lockstep with a more important one (Cost = 60% of Revenue) adds nothing to a
  // chart of its own, so it keeps its KPI but is left out of most charts.
  const lockstepWith = new Map<Measure, Measure>()
  const related: { x: Measure; y: Measure; r: number }[] = []
  for (let a = 0; a < measures.length; a++) {
    for (let b = a + 1; b < measures.length; b++) {
      const x = measures[a], y = measures[b]
      if (lockstepWith.has(x) || lockstepWith.has(y)) continue
      const { r, n } = fit(x.values, y.values)
      if (n < MIN_PAIRS) continue
      if (Math.abs(r) >= LOCKSTEP_CORRELATION) lockstepWith.set(y, x)
      else if (Math.abs(r) >= MIN_CORRELATION) related.push({ x, y, r })
    }
  }
  const independent = measures.filter((m) => !lockstepWith.has(m))

  const followers = new Map<Measure, Measure[]>()
  for (const [m, base] of lockstepWith) followers.set(base, [...(followers.get(base) ?? []), m])
  for (const [base, list] of followers) {
    const names = list.map((m) => m.ref.name)
    notes.push(`${listing(names)} ${names.length > 1 ? 'move' : 'moves'} in lockstep with ${base.ref.name}, so ${names.length > 1 ? 'they are' : 'it is'} probably calculated from it.`)
  }

  // Dimensions (categories) and flags (yes/no). A category where almost every row differs is a label.
  const dimsAll: Dim[] = []
  const flags: Dim[] = []
  const dates: string[] = []
  for (const col of columns) {
    const m = measures.find((x) => x.ref.name === col.name)
    if (m) {
      const base = lockstepWith.get(m)
      const how = `${m.ref.agg === 'sum' ? 'Added up' : 'Averaged'}${m.ref.format === 'number' ? '' : ` (${m.ref.format})`}.`
      roles.push({ name: col.name, role: 'measure', why: base ? `Moves in lockstep with ${base.ref.name}, so it is not charted on its own.` : how })
    } else if (col.kind === 'Number') {
      roles.push({ name: col.name, role: 'ignored', why: 'Looks like a year, rank or label, not an amount.' })
    } else if (col.kind === 'Date') {
      roles.push({ name: col.name, role: 'time', why: dates.length ? `Another date; ${dates[0]} is the timeline.` : 'The timeline for trends.' })
      dates.push(col.name)
    } else if (col.kind === 'Category' || col.kind === 'Boolean') {
      const keys = keysOf(rows, col.name)
      const groups = group(keys, null, 'count').size
      const filled = keys.filter((k) => k !== null).length
      if (groups < 2) {
        roles.push({ name: col.name, role: 'ignored', why: 'Only one value.' })
      } else if (col.kind === 'Boolean') {
        flags.push({ name: col.name, groups })
        roles.push({ name: col.name, role: 'flag', why: 'A yes/no column, used to split totals in two.' })
      } else if (groups > filled * NEAR_UNIQUE) {
        roles.push({ name: col.name, role: 'ignored', why: 'Almost every value is different, so it is a label, not a grouping.' })
      } else {
        dimsAll.push({ name: col.name, groups })
        roles.push({ name: col.name, role: 'dimension', why: `${groups} groups to compare.` })
      }
    } else {
      roles.push({ name: col.name, role: 'ignored', why: IGNORED_WHY[col.kind] ?? 'Not used in charts.' })
    }
  }

  // Alternate readable groupings (Region, Channel) with long lists (Product, Customer) so both
  // reach the chart slots; two-value columns come last.
  const short = dimsAll.filter((d) => d.groups > 2 && d.groups <= 12)
  const long = dimsAll.filter((d) => d.groups > 12)
  const dims = [
    ...Array.from({ length: Math.max(short.length, long.length) }, (_, i) => [short[i], long[i]]).flat(),
    ...dimsAll.filter((d) => d.groups === 2),
  ].filter((d): d is Dim => d !== undefined)

  // The first date column with values is the timeline.
  let date: string | undefined, period: Period | undefined, spanDays = 0
  for (const name of dates) {
    let min: string | null = null, max: string | null = null
    for (const d of daysOf(rows, name)) {
      if (d === null) continue
      if (min === null || d < min) min = d
      if (max === null || d > max) max = d
    }
    if (min === null || max === null || min === max) continue
    date = name
    spanDays = (Date.parse(max) - Date.parse(min)) / DAY
    period = periodFor(spanDays)
    break
  }

  return { rows, columns, roles, notes, measures, independent, related, dims, flags, date, period, spanDays }
}

type Analysis = ReturnType<typeof analyse>

// ---------- Step 2: candidate charts ----------
// Each template is only tried with the columns it needs, so a chart never lacks its columns.

function candidates(a: Analysis): Recipe[] {
  const out: Recipe[] = []
  const add = (kind: ChartKind, measures: (Measure | undefined)[], dims: string[], date?: string, period?: Period) =>
    out.push({ kind, measures: measures.filter((m): m is Measure => !!m).map((m) => m.ref), dims, date, period })

  const ind = a.independent
  const sums = ind.filter((m) => m.ref.agg === 'sum')
  const top = ind.slice(0, 3)
  const groupable = [...a.dims, ...a.flags]
  const isTarget = (m: Measure) => nameHas(m.ref.name, TARGET_WORDS)

  if (a.date && a.period) {
    // Stacked lines: totals (or record counts) for a category with 3 to 6 groups.
    const fewGroups = a.dims.filter((d) => d.groups >= 3 && d.groups <= MAX_SLICES).slice(0, 3)
    for (const m of sums.length ? sums.slice(0, 2) : [undefined]) {
      for (const d of fewGroups) add('stackedLine', [m], [d.name], a.date, a.period)
    }
    // This year vs last year needs data in two calendar years.
    if (a.spanDays > 90) for (const m of top.slice(0, 2)) add('multiXAxisLine', [m], [], a.date, 'month')
    // Each group's total in the last two whole periods.
    for (const m of top.slice(0, 2)) for (const d of a.dims.slice(0, 3)) add('multiBar', [m], [d.name], a.date, a.period)
  }

  // Two measures side by side per group.
  if (ind.length >= 2) for (const d of a.dims.slice(0, 3)) add('multiBar', [ind[0], ind[1]], [d.name])

  // Doughnuts split a total (never an average); with no totals, the row count.
  for (const m of sums.length ? sums.slice(0, 2) : [undefined]) {
    for (const d of groupable.slice(0, 4)) add('doughnut', [m], [d.name])
  }

  // Value against target: pair each target with the measure whose name it shares.
  for (const t of a.measures.filter(isTarget)) {
    const words = tokenize(t.ref.name).filter((w) => !TARGET_WORDS.includes(w))
    const values = a.measures.filter((m) => !isTarget(m) && m.ref.format === t.ref.format)
    // shortcut: with no shared word, only a total of a believable size is paired (30% to 300% of the
    // target), so a goal that is barely started goes unshown. Let the user pick the pair if that matters.
    const believable = (m: Measure) => {
      const share = total(m.values, m.ref.agg) / total(t.values, m.ref.agg)
      return share >= 0.3 && share <= 3
    }
    const v = values.find((m) => tokenize(m.ref.name).some((w) => words.includes(w))) ?? values.find(believable)
    if (v) add('halfDoughnut', [v, t], [])
  }

  // Waterfall: a revenue total and at least one cost or tax column (money; the chart adds them up).
  const money = a.measures.filter((m) => m.ref.format === 'money' && !isTarget(m))
  const revenue = money.find((m) => m.ref.agg === 'sum' && nameHas(m.ref.name, REVENUE_WORDS))
  const isTax = (m: Measure) => nameHas(m.ref.name, TAX_WORDS)
  const cuts = money
    .filter((m) => m !== revenue && (nameHas(m.ref.name, COST_WORDS) || isTax(m)))
    .sort((x, y) => Number(isTax(x)) - Number(isTax(y))) // costs first, then tax
  const profit = money.find((m) => m !== revenue && !cuts.includes(m) && nameHas(m.ref.name, PROFIT_WORDS))
  if (revenue && cuts.length) add('waterfall', [revenue, ...cuts, profit], [])

  // Heatmaps for pairs of the first few groupings.
  const heat = groupable.slice(0, 4)
  for (let i = 0; i < heat.length; i++) {
    for (let j = i + 1; j < heat.length; j++) add('heatmap', [ind[0]], [heat[i].name, heat[j].name])
  }

  // Scatter for the most strongly related pairs (calculated columns were already set aside).
  const pairs = [...a.related].sort((x, y) => Math.abs(y.r) - Math.abs(x.r)).slice(0, 3)
  for (const { x, y } of pairs) add('scatter', [x, y], [])

  for (const m of top) add('histogram', [m], [])
  add('completeness', [], a.columns.map((c) => c.name))
  return out
}

// ---------- Step 3: scoring ----------

// Share of rows where every column the chart needs has a value.
// Approximated by the emptiest column it needs, so each column is counted only once.
function filledShare(rows: Row[], r: Recipe): number {
  if (r.kind === 'completeness' || rows.length === 0) return 1
  const share = (key: string, values: unknown[]) =>
    memo(rows, `f:${key}`, () => values.filter((v) => v !== null).length / rows.length)
  return Math.min(
    ...(r.date ? [share(`d:${r.date}`, daysOf(rows, r.date))] : []),
    ...r.measures.map((m) => share(`n:${m.name}`, numbers(rows, m.name))),
    ...r.dims.map((d) => share(`k:${d}`, keysOf(rows, d))),
  )
}

// mainRank: 0 for the most important measure (e.g. Revenue), 1 for the next...
function scoreOf(kind: ChartKind, built: Built, filled: number, mainRank: number): number {
  let s = BASE_SCORE[kind] + 15 * built.signal + 10 * filled - 5 * mainRank
  if (built.groups !== undefined && (built.groups < 3 || built.groups > 12)) s -= 10 // 3 to 12 groups read best
  return Math.round(s * 10) / 10
}

function toSpec(r: Recipe, built: Built, score: number): ChartSpec {
  const m = r.measures[0] as MeasureRef | undefined
  const shownFormat = built.format ?? m?.format ?? 'number'
  return {
    kind: r.kind, date: r.date, period: r.period, measures: r.measures, dims: r.dims,
    // signal and groups were only needed for the score, so they are left out
    title: built.title, insight: built.insight, note: built.note,
    labels: built.labels, series: built.series, points: built.points, r: built.r, trend: built.trend, by: built.by,
    id: [r.kind, r.date, ...r.measures.map((x) => x.name), ...(r.kind === 'completeness' ? [] : r.dims)].filter(Boolean).join('-'),
    section: SECTION_OF[r.kind],
    score,
    format: shownFormat,
    currency: shownFormat === 'money' ? m?.currency : undefined,
  }
}

// Greedy pick by score, where each chart loses points for every already-picked chart that
// shares a trait (same column, same template, same set of columns). Stops wide data from
// filling every slot with one category or one kind of chart.
const PENALTY: Record<string, number> = { kind: 18, dim: 6, m: 3, cols: 30 }

function pickDiverse(items: ChartSpec[], limit: number): ChartSpec[] {
  const traitsOf = (c: ChartSpec) => [
    `kind:${c.kind}`,
    ...(c.kind === 'completeness' ? [] : c.dims.map((d) => `dim:${d}`)),
    // Only the main measure: a waterfall over 4 measures should not pay four times.
    ...c.measures.slice(0, 1).map((m) => `m:${m.name}`),
    `cols:${[c.date ?? '', ...c.measures.map((m) => m.name), ...c.dims].sort().join('|')}`,
  ]
  // Weak charts are dropped up front; the penalties below only change the order.
  const pool = items.filter((item) => item.score >= MIN_CHART_SCORE).map((item) => ({ item, traits: traitsOf(item) }))
  const used = new Map<string, number>()
  const picked: ChartSpec[] = []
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

// ---------- KPIs ----------

// The measure the page leads with: revenue, else profit, else the first total.
function mainMeasure(measures: Measure[]): Measure | undefined {
  const usable = measures.filter((m) => !nameHas(m.ref.name, TARGET_WORDS))
  return (
    usable.find((m) => nameHas(m.ref.name, REVENUE_WORDS)) ??
    usable.find((m) => nameHas(m.ref.name, PROFIT_WORDS)) ??
    usable.find((m) => m.ref.agg === 'sum') ??
    usable[0]
  )
}

// Up to three cards: the main measure, then profit and cost, then whatever else there is.
// A file with nothing to add up gets one record count instead.
function buildKpis(a: Analysis): Kpi[] {
  const main = mainMeasure(a.measures)
  const rank = (m: Measure) =>
    m === main ? 0
      : nameHas(m.ref.name, TARGET_WORDS) ? 4
      : nameHas(m.ref.name, COST_WORDS) ? 2
      : nameHas(m.ref.name, PROFIT_WORDS) ? 1 : 3
  const kpis: Kpi[] = [...a.measures]
    .sort((x, y) => rank(x) - rank(y))
    .slice(0, MAX_KPI_CARDS)
    .map((m) => ({
      id: `kpi-${m.ref.name}`,
      label: `${aggWord(m.ref.agg)} ${m.ref.name}`,
      value: 0,
      format: m.ref.format,
      currency: m.ref.currency,
      measure: m.ref,
    }))
  if (!kpis.length) kpis.push({ id: 'kpi-rows', label: 'Records', value: 0, format: 'number' })
  return refreshKpis(kpis, a.rows, { date: a.date })
}

// ---------- Step 4: the plan ----------

export function planDashboard(dataset: CleanedDataset): DashboardPlan {
  const a = analyse(dataset)
  const seen = new Set<string>()
  const make = (recipe: Recipe): ChartSpec | null => {
    const built = BUILDERS[recipe.kind](a.rows, recipe)
    if (!built) return null
    const mainRank = a.measures.findIndex((m) => m.ref.name === recipe.measures[0]?.name)
    return toSpec(recipe, built, scoreOf(recipe.kind, built, filledShare(a.rows, recipe), Math.max(0, mainRank)))
  }
  const all: ChartSpec[] = []
  for (const recipe of candidates(a)) {
    const spec = make(recipe)
    if (!spec || seen.has(spec.id)) continue
    seen.add(spec.id)
    all.push(spec)
  }

  const main = mainMeasure(a.measures)?.ref
  const featured: ChartSpec[] = []
  if (main) {
    const base = { measures: [main], dims: [] as string[] }
    const trend = a.date && a.period
      ? make({ ...base, kind: 'multiXAxisLine', date: a.date, period: 'month' }) ??
        make({ ...base, kind: 'line', date: a.date, period: a.period })
      : null
    // The most detailed grouping that still reads well.
    const dim = [...a.dims].filter((d) => d.groups <= 30).sort((x, y) => y.groups - x.groups)[0] ?? a.dims[0]
    const drivers = dim ? make({ ...base, kind: 'ranked', dims: [dim.name] }) : make({ ...base, kind: 'histogram' })
    const flow = all.find((c) => c.kind === 'waterfall')
    featured.push(...[trend, drivers, flow].filter((c): c is ChartSpec => !!c))
  }

  // One chart per template and set of groupings, preferring the main measure, so the list does not
  // repeat itself for Cost, Profit and so on. Scatter plots differ by their pair, so all stay.
  const keyOf = (c: ChartSpec) => (c.kind === 'scatter' ? c.id : [c.kind, c.date, ...c.dims].join('|'))
  const taken = new Set(featured.map(keyOf))
  for (const c of featured) if (c.kind === 'ranked') taken.add(['doughnut', undefined, ...c.dims].join('|'))
  const isMain = (c: ChartSpec) => Number(c.measures[0]?.name === main?.name)
  const rest = [...all]
    .sort((x, y) => isMain(y) - isMain(x) || y.score - x.score)
    .filter((c) => {
      if (taken.has(keyOf(c))) return false
      taken.add(keyOf(c))
      return true
    })
  const kept = pickDiverse(rest, MAX_CHARTS - featured.length)
  // Data without a main measure (or with too little for three) is topped up from the best of the rest.
  featured.push(...kept.splice(0, Math.max(0, 3 - featured.length)))
  return {
    roles: a.roles,
    kpis: buildKpis(a),
    featured,
    sections: SECTIONS
      .map((name) => ({ name, charts: kept.filter((c) => c.section === name) }))
      .filter((s) => s.charts.length > 0),
    notes: a.notes,
    timeline: a.date,
  }
}

// Keeps the rows that pass the filter bar. With no filter it returns the same array, so the
// charts' cached columns are reused.
export function filterRows(rows: Row[], f: RowFilter): Row[] {
  const byDate = !!f.date && !!(f.from || f.to)
  const keep = f.dim && f.keep?.length ? new Set(f.keep) : null
  const search = f.search?.text.trim() ? f.search : null
  if (!byDate && !keep && !search) return rows
  return rows.filter((row) => {
    // shortcut: searching turns every cell into text on each keystroke; index the rows if huge files feel slow.
    if (search && !matchesSearch(row, search)) return false
    if (byDate) {
      const d = isoDay(row[f.date!])
      if (d === null || (f.from && d < f.from) || (f.to && d > f.to)) return false
    }
    if (keep) {
      const k = categoryKey(row[f.dim!])
      if (k === null || !keep.has(k)) return false
    }
    return true
  })
}

// Sales volume under plainer names: a rise is good, unless the name says it is money given away or owed.
const VOLUME_WORDS = ['amount', 'qty', 'quantity', 'units']
const UNCLEAR_WORDS = ['discount', 'refund', 'refunds', 'return', 'returns', 'returned', 'due', 'outstanding', 'overdue', 'loss', 'debt']

// Is a rise in this card good news? Unknown measures (and the record count) stay neutral.
export function changeTone(kpi: Kpi): 'good' | 'bad' | 'flat' {
  const name = kpi.measure?.name
  if (!name || !kpi.change) return 'flat'
  if (nameHas(name, COST_WORDS) || nameHas(name, TAX_WORDS)) return kpi.change > 0 ? 'bad' : 'good'
  if (nameHas(name, REVENUE_WORDS) || nameHas(name, PROFIT_WORDS)) return kpi.change > 0 ? 'good' : 'bad'
  if (nameHas(name, VOLUME_WORDS) && !nameHas(name, UNCLEAR_WORDS)) return kpi.change > 0 ? 'good' : 'bad'
  return 'flat'
}

type Comparison = { prev: Row[]; cur: Row[]; label: string }

const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)

// No dates picked: the last two whole periods of the rows.
function latestPeriods(rows: Row[], date: string): Comparison | null {
  const days = daysOf(rows, date).filter((d): d is string => d !== null).sort()
  if (days.length < 2 || days[0] === days[days.length - 1]) return null
  const period = periodFor((Date.parse(days[days.length - 1]) - Date.parse(days[0])) / DAY)
  const tl = timeline(rows, date, period)
  if (!tl || tl.whole.length < 2) return null
  const [prev, cur] = tl.whole.slice(-2)
  return {
    prev: rows.filter((_, i) => tl.keys[i] === prev),
    cur: rows.filter((_, i) => tl.keys[i] === cur),
    label: `${periodName(cur, period)} vs ${periodName(prev, period)}`,
  }
}

// A whole month or year picked: it against the one before. Any other range, or a period the file
// only partly covers, is not compared. `all` is the unfiltered file; `rows` ignores the dates.
function pickedPeriods(all: Row[], rows: Row[], date: string, from: string, to: string): Comparison | null {
  const start = new Date(from)
  const y = start.getUTCFullYear(), m = start.getUTCMonth()
  const months = [1, 12].find((n) => isoOf(Date.UTC(y, m + n, 0)) === to)
  if (start.getUTCDate() !== 1 || !months) return null
  const prevFrom = isoOf(Date.UTC(y, m - months, 1))
  const days = daysOf(all, date).filter((d): d is string => d !== null).sort()
  const slack = SLACK_DAYS[months === 1 ? 'month' : 'year'] * DAY
  if (!days.length || Date.parse(days[0]) > Date.parse(prevFrom) + slack || Date.parse(days[days.length - 1]) < Date.parse(to) - slack) return null
  const name = (iso: string) => {
    if (months === 1) return monthLabel(iso)
    return yearLabel(Number(iso.slice(0, 4)), iso.slice(5, 7) === '01' ? 'year' : 'fy')
  }
  const own = daysOf(rows, date)
  const between = (a: string, b: string) => rows.filter((_, i) => own[i] !== null && own[i]! >= a && own[i]! <= b)
  return {
    prev: between(prevFrom, isoOf(Date.UTC(y, m, 0))),
    cur: between(from, to),
    label: `${name(from)} vs ${name(prevFrom)}`,
  }
}

// Which two sets of rows a change compares, for the current filter.
function comparisonFor(all: Row[], filter: RowFilter): Comparison | null {
  const { date, from, to } = filter
  if (!date) return null
  const undated = filterRows(all, { ...filter, from: undefined, to: undefined })
  if (!from && !to) return latestPeriods(undated, date)
  return from && to ? pickedPeriods(all, undated, date, from, to) : null
}

// % change of a measure (or of the row count) between the two sets.
function changeBetween(prev: Row[], cur: Row[], m?: MeasureRef): number | null {
  const of = (part: Row[]) => {
    if (!m) return part.length
    const values = numbers(part, m.name)
    return values.some((v) => v !== null) ? total(values, m.agg) : null
  }
  const before = of(prev), after = of(cur)
  return before === null || after === null || !cur.length ? null : pctChange(before, after)
}

// A group's change is only worth showing against a base that is not tiny.
const PILL_MIN_ROWS = 5
const PILL_MIN_BASE = 0.1 // previous value, as a share of the current one

// The same comparison for each value of a category, for the pills beside the ranked bars.
export function groupChanges(m: MeasureRef, dim: string, all: Row[], filter: RowFilter) {
  const cmp = comparisonFor(all, filter)
  if (!cmp) return null
  const split = (part: Row[]) => {
    const out = new Map<string, Row[]>()
    for (const row of part) {
      const key = categoryKey(row[dim])
      if (key === null) continue
      const list = out.get(key)
      if (list) list.push(row)
      else out.set(key, [row])
    }
    return out
  }
  const before = split(cmp.prev)
  const changes = new Map<string, { change: number; tone: ReturnType<typeof changeTone> }>()
  for (const [key, rows] of split(cmp.cur)) {
    const prev = before.get(key) ?? []
    if (prev.length < PILL_MIN_ROWS) continue
    const sizeOf = (part: Row[]) => Math.abs(total(numbers(part, m.name), m.agg))
    if (sizeOf(prev) < sizeOf(rows) * PILL_MIN_BASE) continue
    const change = changeBetween(prev, rows, m)
    if (change !== null) changes.set(key, { change, tone: changeTone({ id: key, label: key, value: 0, format: m.format, measure: m, change }) })
  }
  return { label: cmp.label, changes }
}

// Works the KPI cards out for the filtered rows. The cards stay the same; only the numbers and
// the periods the change badge compares follow the filter.
export function refreshKpis(kpis: Kpi[], all: Row[], filter: RowFilter): Kpi[] {
  const rows = filterRows(all, filter)
  const cmp = comparisonFor(all, filter)
  const change = (m?: MeasureRef) => {
    const c = cmp && changeBetween(cmp.prev, cmp.cur, m)
    return !cmp || c === null ? {} : { change: c, changeLabel: cmp.label }
  }
  return kpis.map((k) => {
    // The old change and detail are dropped, then worked out again below.
    const rest = { ...k }
    delete rest.change
    delete rest.changeLabel
    delete rest.detail
    if (!k.measure) return { ...rest, value: rows.length, ...change() }
    const values = numbers(rows, k.measure.name)
    const present = values.filter((v) => v !== null).length
    return {
      ...rest,
      value: total(values, k.measure.agg),
      detail: present < rows.length ? `${rows.length - present} missing values` : undefined,
      ...change(k.measure),
    }
  })
}

// Rebuilds one chart for a filtered set of rows (date range, category chips). Returns null
// when the filtered rows no longer hold enough data for it.
export function refreshChart(spec: ChartSpec, rows: Row[], dates?: { all: Row[]; filter: RowFilter }): ChartSpec | null {
  const ranged = dates && forRange(spec, dates.all, dates.filter)
  const built = ranged === undefined ? BUILDERS[spec.kind](rows, spec) : ranged
  return built ? { ...spec, ...toSpec(spec, built, spec.score) } : null
}

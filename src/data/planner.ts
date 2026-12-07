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
  change?: number // % change of the last whole period against the one before
  changeLabel?: string // e.g. "vs 2024-11"
  measure?: MeasureRef // what the card adds up, so it can be worked out again for filtered rows
}

export type ChartKind =
  | 'stackedLine' | 'multiBar' | 'multiXAxisLine' | 'doughnut' | 'halfDoughnut' | 'radar'
  | 'candlestick' | 'waterfall' | 'heatmap' | 'scatter' | 'histogram' | 'completeness'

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
  why: string // why this chart was chosen
  note?: string // caveat, e.g. a partly covered month
  score: number
  format: ValueFormat // how to print the values
  currency?: string

  // The recipe: the columns this chart is built from.
  date?: string
  period?: Period
  measures: MeasureRef[]
  dims: string[]

  // The data, in a shape that maps straight onto ECharts.
  //   stackedLine, multiBar, multiXAxisLine: labels = x axis, one series per line or bar group
  //   doughnut, histogram, completeness:      labels = slices or bars, one series
  //   halfDoughnut:   labels ['Actual', 'Target'], one series [actual, target]
  //   radar:          labels = measures (axes, scaled 0-100), one series per group
  //   candlestick:    labels = periods, series Open, Close, Low, High and a moving average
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
  sections: Section[]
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
  if (!s.text.trim()) return true
  return s.column ? cellMatches(row[s.column], s) : Object.values(row).some((v) => cellMatches(v, s))
}

// Does one cell match? (The detail panel uses this to mark the cells that made a row match.)
export function cellMatches(v: unknown, s: Search): boolean {
  const needle = s.text.trim().toLowerCase()
  if (!needle || v === null || v === undefined) return false
  const t = String(v).toLowerCase()
  return s.exact ? t === needle : t.includes(needle)
}

// ---------- Tuning ----------

const MAX_CHARTS = 16
const MIN_CHART_SCORE = 35 // weaker candidates are dropped even if slots are free
const MAX_KPI_MEASURES = 3 // plus the Records card = 4 cards
const MAX_SLICES = 6
const MAX_BAR_GROUPS = 8
const MAX_HEAT_GROUPS = 10
const MAX_RADAR_GROUPS = 5
const MAX_RADAR_MEASURES = 8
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
  stackedLine: 'Performance', multiXAxisLine: 'Performance', candlestick: 'Performance',
  multiBar: 'Performance', halfDoughnut: 'Performance', waterfall: 'Performance',
  doughnut: 'Composition', heatmap: 'Composition',
  radar: 'Relationships', scatter: 'Relationships',
  histogram: 'Distribution and quality', completeness: 'Distribution and quality',
}

// Starting score per template: the finance views an executive looks for first rank highest.
const BASE_SCORE: Record<ChartKind, number> = {
  halfDoughnut: 90, waterfall: 88, multiXAxisLine: 86, stackedLine: 82, multiBar: 76,
  doughnut: 74, candlestick: 72, heatmap: 64, radar: 58, scatter: 56, histogram: 44, completeness: 40,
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

// The top groups, with the rest folded into "Other" so slices still add up to the total.
function topWithOther(map: Map<string, number>, limit: number) {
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
      note: partial.length ? `${listing(partial)} ${partial.length > 1 ? 'are' : 'is'} only partly covered by the data.` : undefined,
    }
  })
}

// ---------- Chart builders ----------
// One function per template. Each returns null when the rows don't hold enough data for it.

type Recipe = Pick<ChartSpec, 'kind' | 'date' | 'period' | 'measures' | 'dims'>

type Built = Pick<ChartSpec, 'title' | 'insight' | 'why' | 'note' | 'labels' | 'series' | 'points' | 'r' | 'trend'> & {
  format?: ValueFormat // when the values are not in the measure's own format
  signal: number // 0-1: how much the chart has to say (spread, correlation...)
  groups?: number // how many groups it compares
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
  const groups = ranked(totals)
  if (groups.length < 3 || groups.length > MAX_SLICES) return null
  const cells = group2(tl.keys, keys, values, agg)

  const share = totals.get(groups[0])! / (sumOf(totals) || 1)
  let insight = `${groups[0]} accounts for the largest share of ${what(m)} (${Math.round(share * 100)}%).`
  // Fastest grower between the first and last whole periods.
  if (tl.whole.length >= 2) {
    const a = tl.whole[0], b = tl.whole[tl.whole.length - 1]
    let best: { g: string; c: number } | null = null
    for (const g of groups) {
      const c = pctChange(cells.get(a)?.get(g) ?? 0, cells.get(b)?.get(g) ?? 0)
      if (c !== null && (!best || c > best.c)) best = { g, c }
    }
    if (best && best.c > 0) insight += ` ${best.g} grew fastest (${signed(best.c)} from ${a} to ${b}).`
  }
  return {
    title: `${cap(what(m))} by ${dim} over time`,
    insight,
    why: `${r.date} gives a timeline and ${dim} splits ${what(m)} into ${groups.length} groups.`,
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
    title: `${cap(what(m))}: ${cur} vs ${prev}`,
    insight: c === null
      ? `Compares ${what(m)} month by month in ${prev} and ${cur}.`
      : `Over the ${common.length} months covered in both years, ${what(m)} in ${cur} is ${Math.abs(c)}% ${c >= 0 ? 'above' : 'below'} ${prev}.`,
    why: `The data covers ${prev} and ${cur}, so the same months can be compared year on year.`,
    note: tl.note,
    labels: MONTHS,
    series: [prev, cur].map((y) => ({ name: y, values: MONTHS.map((_, i) => byMonth.get(`${y}-${pad2(i + 1)}`) ?? null) })),
    signal: clamp01(Math.abs(c ?? 0) / 50),
  }
}

// Date + measure: per period the first (open), last (close), lowest and highest value,
// plus a 3-period moving average of the close.
const candlestick: Builder = (rows, r) => {
  const m = r.measures[0]
  const tl = timeline(rows, r.date!, r.period!)
  if (!tl) return null
  const values = numbers(rows, m.name)
  const days = daysOf(rows, r.date!)
  type Candle = { openDay: string; open: number; closeDay: string; close: number; low: number; high: number }
  const candles = new Map<string, Candle>()
  tl.keys.forEach((k, i) => {
    const v = values[i], d = days[i]
    if (k === null || v === null || d === null) return
    const c = candles.get(k)
    if (!c) {
      candles.set(k, { openDay: d, open: v, closeDay: d, close: v, low: v, high: v })
      return
    }
    if (d < c.openDay) { c.openDay = d; c.open = v }
    if (d >= c.closeDay) { c.closeDay = d; c.close = v }
    if (v < c.low) c.low = v
    if (v > c.high) c.high = v
  })
  const labels = tl.labels.filter((l) => candles.has(l))
  if (labels.length < 4) return null
  const pick = (f: (c: Candle) => number) => labels.map((l) => f(candles.get(l)!))
  const close = pick((c) => c.close)
  const average = close.map((_, i) => (i < 2 ? null : (close[i] + close[i - 1] + close[i - 2]) / 3))

  // Trend of the moving average across whole periods; otherwise the widest swing.
  const wholeAvg = labels.map((l, i) => ({ l, v: average[i] })).filter((p) => p.v !== null && tl.whole.includes(p.l))
  const first = wholeAvg[0], last = wholeAvg[wholeAvg.length - 1]
  const c = wholeAvg.length >= 2 ? pctChange(first.v!, last.v!) : null
  let insight: string
  if (c !== null && c !== 0) {
    insight = `The 3-${r.period} moving average of ${m.name} ${c > 0 ? 'rose' : 'fell'} ${Math.abs(c)}% from ${first.l} to ${last.l}.`
  } else {
    let widest = labels[0]
    for (const l of labels) {
      const k = candles.get(l)!, w = candles.get(widest)!
      if (k.high - k.low > w.high - w.low) widest = l
    }
    const k = candles.get(widest)!
    insight = `${m.name} swung most in ${widest}, from ${fmt(k.low, m)} to ${fmt(k.high, m)}.`
  }
  return {
    title: `${m.name} by ${r.period}: open, close and range`,
    insight,
    why: `${m.name} changes from row to row, so each ${r.period} shows where it opened, closed, and its low and high.`,
    note: tl.note,
    labels,
    series: [
      { name: 'Open', values: pick((k) => k.open) },
      { name: 'Close', values: close },
      { name: 'Low', values: pick((k) => k.low) },
      { name: 'High', values: pick((k) => k.high) },
      { name: `3-${r.period} average`, values: average },
    ],
    signal: clamp01(Math.abs(c ?? 0) / 50),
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
    const [prev, cur] = tl.whole.slice(-2)
    const values = numbers(rows, m.name)
    const all = group(keys, values, m.agg)
    const groups = ranked(all).slice(0, MAX_BAR_GROUPS)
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
      title: `${cap(what(m))} by ${all.size > groups.length ? `top ${groups.length} ` : ''}${dim}: ${cur} vs ${prev}`,
      insight: diff !== 0
        ? `${best} moved the most: ${what(m)} ${diff > 0 ? 'rose' : 'fell'} from ${fmt(at(prev, best), m)} in ${prev} to ${fmt(at(cur, best), m)} in ${cur}.`
        : `Compares ${what(m)} in ${prev} and ${cur} for each ${dim}.`,
      why: `${dim} has ${all.size} groups, and ${prev} and ${cur} are the last two whole ${r.period}s in the data.`,
      labels: groups,
      series: [prev, cur].map((p) => ({ name: p, values: groups.map((g) => at(p, g)) })),
      signal: clamp01(Math.abs(overall ?? 0) / 50),
      groups: all.size,
    }
  }

  // Two measures for each group.
  const [a, b] = r.measures
  const ga = group(keys, numbers(rows, a.name), a.agg)
  const gb = group(keys, numbers(rows, b.name), b.agg)
  const groups = ranked(ga).slice(0, MAX_BAR_GROUPS)
  if (groups.length < 2) return null
  const leaderB = ranked(new Map(groups.map((g) => [g, gb.get(g) ?? 0])))[0]
  return {
    title: `${a.name} and ${b.name} by ${ga.size > groups.length ? `top ${groups.length} ` : ''}${dim}`,
    insight: leaderB === groups[0]
      ? `${groups[0]} leads on both ${what(a)} and ${what(b)}.`
      : `${groups[0]} leads on ${what(a)}, but ${leaderB} leads on ${what(b)}.`,
    why: `Puts ${a.name} and ${b.name} side by side for each ${dim}.`,
    labels: groups,
    series: [
      { name: a.name, values: groups.map((g) => ga.get(g) ?? 0) },
      { name: b.name, values: groups.map((g) => gb.get(g) ?? 0) },
    ],
    signal: leaderB === groups[0] ? 0.4 : 0.7,
    groups: ga.size,
  }
}

// A total (or the row count) split by a category: at most 6 slices, the rest in "Other".
const doughnut: Builder = (rows, r) => {
  const m = r.measures[0] as MeasureRef | undefined
  const dim = r.dims[0]
  const totals = group(keysOf(rows, dim), m ? numbers(rows, m.name) : null, m ? 'sum' : 'count')
  if (totals.size < 2) return null
  const whole = sumOf(totals)
  if (whole <= 0) return null
  const slices = topWithOther(totals, MAX_SLICES)
  const top3 = ranked(totals).slice(0, 3).reduce((s, k) => s + totals.get(k)!, 0)
  return {
    title: `Share of ${what(m)} by ${dim}`,
    insight: `${slices[0].label} makes up ${pct(slices[0].value, whole)}% of ${what(m)}.` +
      (totals.size > 3 ? ` The top 3 together make up ${pct(top3, whole)}%.` : ''),
    why: `${cap(what(m))} adds up to a total, and ${dim} splits it into ${totals.size} groups.`,
    labels: slices.map((s) => s.label),
    series: [{ name: m?.name ?? 'Records', values: slices.map((s) => s.value) }],
    signal: standout(slices[0].value / whole, totals.size),
    groups: totals.size,
  }
}

// A value against its target, budget or maximum.
const halfDoughnut: Builder = (rows, r) => {
  const [v, t] = r.measures
  const actual = total(numbers(rows, v.name), v.agg)
  const target = total(numbers(rows, t.name), t.agg)
  if (target <= 0) return null
  return {
    title: `${v.name} against ${t.name}`,
    insight: `${v.name} reached ${pct(actual, target)}% of ${t.name} (${fmt(actual, v)} of ${fmt(target, t)}).`,
    why: `${t.name} looks like a target for ${v.name}, so progress against it is shown.`,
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
    title: `From ${rev.name} to ${endName}`,
    insight: `${listing(names)} ${names.length > 1 ? 'take' : 'takes'} ${pct(taken, revenue)}% of ${rev.name}, leaving ${pct(end, revenue)}% as ${profit?.name ?? 'what remains'}.`,
    why: `${rev.name} and ${listing(names)} are all in the data, so ${rev.name} can be traced down to ${profit?.name ?? 'what remains'}.`,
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
  const gx = ranked(group(kx, values, agg)).slice(0, MAX_HEAT_GROUPS)
  const gy = ranked(group(ky, values, agg)).slice(0, MAX_HEAT_GROUPS)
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
    why: `${dx} and ${dy} together show where ${what(m)} is concentrated.`,
    labels: gx,
    series,
    signal: mean ? clamp01(sd / Math.abs(mean)) : 0,
    groups: gx.length,
  }
}

// 3 to 8 measures for the largest few groups. Each axis is scaled so the top group scores 100.
const radar: Builder = (rows, r) => {
  const dim = r.dims[0]
  const keys = keysOf(rows, dim)
  // Largest groups only; a group of 2 rows (often a typo like "Nrth") would win on averages by luck.
  const counts = group(keys, null, 'count')
  const groups = ranked(counts).filter((g) => counts.get(g)! >= MIN_PAIRS).slice(0, MAX_RADAR_GROUPS)
  if (groups.length < 2) return null
  const leads = new Map<string, number>()
  let spread = 0
  const axes = r.measures.map((m) => {
    const g = group(keys, numbers(rows, m.name), m.agg)
    const vals = groups.map((k) => g.get(k) ?? 0)
    const high = Math.max(...vals), low = Math.min(...vals)
    const scale = Math.max(...vals.map(Math.abs))
    const leader = groups[vals.indexOf(high)]
    leads.set(leader, (leads.get(leader) ?? 0) + 1)
    spread += scale ? (high - low) / scale : 0
    return vals.map((v) => (scale ? Math.round((v / scale) * 100) : 0))
  })
  const topLeader = ranked(leads)[0]
  const k = leads.get(topLeader)!
  const n = r.measures.length
  return {
    title: `${dim} across ${n} measures`,
    insight: k >= 2
      ? `${topLeader} leads on ${k} of ${n} measures.`
      : `No single ${dim} leads on more than one measure.`,
    why: `${n} measures are compared for the ${groups.length} largest ${dim} groups; each axis is scaled so the top group scores 100.`,
    labels: r.measures.map((m) => m.name),
    series: groups.map((g, gi) => ({ name: g, values: axes.map((axis) => axis[gi]) })),
    format: 'number',
    signal: clamp01(spread / n),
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
    why: `${xm.name} and ${ym.name} are correlated (r = ${rText}), so the pair is plotted with a trendline.`,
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
    why: `Shows how ${m.name} values are spread and whether a few large values dominate.`,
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
    why: `${gaps.length} ${gaps.length > 1 ? 'columns have' : 'column has'} empty cells, which can make totals look lower than they are.`,
    labels: gaps.map((g) => g.name),
    series: [{ name: 'Missing', values: gaps.map(share) }],
    format: 'percent',
    signal: clamp01(gaps[0].share * 5),
  }
}

const BUILDERS: Record<ChartKind, Builder> = {
  stackedLine, multiBar, multiXAxisLine, doughnut, halfDoughnut, radar,
  candlestick, waterfall, heatmap, scatter, histogram, completeness,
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
    // Candlestick: prices suit it best (an averaged money column), otherwise the main measure.
    const candle = ind.find((m) => m.ref.agg === 'avg' && m.ref.format === 'money') ?? ind[0]
    if (candle) add('candlestick', [candle], [], a.date, a.spanDays > 90 ? 'month' : 'week')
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
    const v = values.find((m) => tokenize(m.ref.name).some((w) => words.includes(w))) ?? values[0]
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

  // Radar: 3 to 8 measures for a grouping with a few large groups.
  if (ind.length >= 3) for (const d of a.dims.slice(0, 3)) add('radar', ind.slice(0, MAX_RADAR_MEASURES), [d.name])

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
    title: built.title, insight: built.insight, why: built.why, note: built.note,
    labels: built.labels, series: built.series, points: built.points, r: built.r, trend: built.trend,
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
    // Only the main measure: a radar over 6 measures shouldn't pay six times.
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

function buildKpis(a: Analysis): Kpi[] {
  const { rows } = a
  const tl = a.date && a.period ? timeline(rows, a.date, a.period) : null
  // The last two whole periods give the change badge.
  const [prev, cur] = tl && tl.whole.length >= 2 ? tl.whole.slice(-2) : []
  const change = (values: (number | null)[] | null, agg: Agg) => {
    if (!tl || !prev) return {}
    const g = group(tl.keys, values, agg)
    const c = pctChange(g.get(prev) ?? 0, g.get(cur) ?? 0)
    return c === null ? {} : { change: c, changeLabel: `vs ${prev}` }
  }

  const kpis: Kpi[] = [{ id: 'kpi-rows', label: 'Records', value: rows.length, format: 'number', ...change(null, 'count') }]
  for (const m of a.measures.slice(0, MAX_KPI_MEASURES)) {
    const present = m.values.filter((v) => v !== null).length
    kpis.push({
      id: `kpi-${m.ref.name}`,
      label: `${aggWord(m.ref.agg)} ${m.ref.name}`,
      value: total(m.values, m.ref.agg),
      format: m.ref.format,
      currency: m.ref.currency,
      measure: m.ref,
      detail: present < rows.length ? `${rows.length - present} missing values` : undefined,
      ...change(m.values, m.ref.agg),
    })
  }
  return kpis
}

// ---------- Step 4: the plan ----------

export function planDashboard(dataset: CleanedDataset): DashboardPlan {
  const a = analyse(dataset)
  const all: ChartSpec[] = []
  const seen = new Set<string>()
  for (const recipe of candidates(a)) {
    const built = BUILDERS[recipe.kind](a.rows, recipe)
    if (!built) continue
    const mainRank = a.measures.findIndex((m) => m.ref.name === recipe.measures[0]?.name)
    const spec = toSpec(recipe, built, scoreOf(recipe.kind, built, filledShare(a.rows, recipe), Math.max(0, mainRank)))
    if (seen.has(spec.id)) continue
    seen.add(spec.id)
    all.push(spec)
  }
  const kept = pickDiverse(all, MAX_CHARTS)
  return {
    roles: a.roles,
    kpis: buildKpis(a),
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

// Works the KPI cards out again for the filtered rows. The cards stay the same; only the numbers
// (and the period the change badge compares) follow the rows. `date` is plan.timeline.
export function refreshKpis(kpis: Kpi[], rows: Row[], date?: string): Kpi[] {
  let tl: Timeline | null = null
  if (date) {
    const days = daysOf(rows, date).filter((d): d is string => d !== null).sort()
    if (days.length > 1 && days[0] !== days[days.length - 1]) {
      tl = timeline(rows, date, periodFor((Date.parse(days[days.length - 1]) - Date.parse(days[0])) / DAY))
    }
  }
  const [prev, cur] = tl && tl.whole.length >= 2 ? tl.whole.slice(-2) : []
  const change = (values: (number | null)[] | null, agg: Agg) => {
    if (!tl || !prev) return {}
    const c = pctChange(group(tl.keys, values, agg).get(prev) ?? 0, group(tl.keys, values, agg).get(cur) ?? 0)
    return c === null ? {} : { change: c, changeLabel: `vs ${prev}` }
  }
  return kpis.map((k) => {
    const { change: _c, changeLabel: _l, detail: _d, ...rest } = k
    if (!k.measure) return { ...rest, value: rows.length, ...change(null, 'count') }
    const values = numbers(rows, k.measure.name)
    const present = values.filter((v) => v !== null).length
    return {
      ...rest,
      value: total(values, k.measure.agg),
      detail: present < rows.length ? `${rows.length - present} missing values` : undefined,
      ...change(values, k.measure.agg),
    }
  })
}

// Rebuilds one chart for a filtered set of rows (date range, category chips). Returns null
// when the filtered rows no longer hold enough data for it.
export function refreshChart(spec: ChartSpec, rows: Row[]): ChartSpec | null {
  const built = BUILDERS[spec.kind](rows, spec)
  return built ? { ...spec, ...toSpec(spec, built, spec.score) } : null
}

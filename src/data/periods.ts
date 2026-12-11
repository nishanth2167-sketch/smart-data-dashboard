// Date ranges for the top-bar picker. "Today" and "This month" are measured from the LAST day
// in the data, not from the real calendar, because an uploaded file is usually old.

export type Preset = 'all' | 'today' | 'month' | 'quarter' | 'year' | 'fy' | 'custom'

// The month (1–12) the financial year starts in: April by default (India, UK). The picker can
// change it; 1 makes the financial year the calendar year.
let FY_START_MONTH = 4
export const fyStartMonth = () => FY_START_MONTH
export function setFyStartMonth(month: number) {
  if (Number.isInteger(month) && month >= 1 && month <= 12) FY_START_MONTH = month
}

export type Range = { from?: string; to?: string }

const pad = (n: number) => String(n).padStart(2, '0')
const day = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
// Last day of a month (month is 1–12): day 0 of the next month.
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

// The financial year that holds an ISO day, as the year it starts in (Apr 2023–Mar 2024 = 2023).
// Labels name it by the year it ends in instead (FY24).
const fyOf = (iso: string) => (Number(iso.slice(5, 7)) >= FY_START_MONTH ? Number(iso.slice(0, 4)) : Number(iso.slice(0, 4)) - 1)

// "Q1 FY25" for an ISO day. The year is named by the one it ends in, as finance files write it.
export function quarterName(iso: string): string {
  const q = Math.floor(((Number(iso.slice(5, 7)) - FY_START_MONTH + 12) % 12) / 3) + 1
  return `Q${q} ${yearLabel(fyOf(iso), 'fy')}`
}

// Years to offer in the year picker, newest first: every calendar or financial year the data touches.
export function yearsBetween(min: string, max: number | string, type: 'year' | 'fy'): number[] {
  const [a, b] = type === 'year' ? [Number(min.slice(0, 4)), Number(String(max).slice(0, 4))] : [fyOf(min), fyOf(String(max))]
  return Array.from({ length: b - a + 1 }, (_, i) => b - i)
}

// "2023" for a calendar year; "FY24" for the financial year that starts in 2023 and ends in 2024.
export const yearLabel = (y: number, type: 'year' | 'fy') =>
  type === 'year' ? String(y) : `FY${String(FY_START_MONTH === 1 ? y : y + 1).slice(2)}`

// The first and last day (ISO strings) of a preset, counted back from `anchor` (an ISO day).
// `year` picks a calendar or financial year; without it the one holding the anchor is used.
export function presetRange(preset: Preset, anchor: string, year?: number): Range {
  const y = Number(anchor.slice(0, 4))
  const m = Number(anchor.slice(5, 7))
  switch (preset) {
    case 'today':
      return { from: anchor, to: anchor }
    case 'month':
      return { from: day(y, m, 1), to: day(y, m, lastDay(y, m)) }
    case 'quarter': {
      const first = Math.floor((m - 1) / 3) * 3 + 1
      return { from: day(y, first, 1), to: day(y, first + 2, lastDay(y, first + 2)) }
    }
    case 'year': {
      const cy = year ?? y
      return { from: day(cy, 1, 1), to: day(cy, 12, 31) }
    }
    case 'fy': {
      const start = year ?? fyOf(anchor)
      const endMonth = FY_START_MONTH === 1 ? 12 : FY_START_MONTH - 1
      const endYear = FY_START_MONTH === 1 ? start : start + 1
      return { from: day(start, FY_START_MONTH, 1), to: day(endYear, endMonth, lastDay(endYear, endMonth)) }
    }
    default:
      return {} // 'all' and 'custom' are not worked out here
  }
}

// ---------- What the top-bar picker chooses ----------

// all = everything; year = a whole calendar or financial year; month = one month; custom = two dates.
export type Period = {
  kind: 'all' | 'year' | 'month' | 'custom'
  type: 'fy' | 'year' // financial or calendar view of the picker
  year?: number // for 'year', and the tab being viewed
  month?: string // 'YYYY-MM', for 'month'
  from?: string
  to?: string
}

export const ALL_TIME: Period = { kind: 'all', type: 'fy' }

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const monthLabel = (ym: string) => `${MONTH_NAMES[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`

// The 12 months ('YYYY-MM') shown for one year tab: Apr–Mar for a financial year, Jan–Dec otherwise.
export function monthsOf(year: number, type: 'fy' | 'year'): string[] {
  const first = type === 'year' ? 1 : FY_START_MONTH
  return Array.from({ length: 12 }, (_, i) => {
    const m = first - 1 + i
    return `${year + Math.floor(m / 12)}-${pad((m % 12) + 1)}`
  })
}

// The first and last day a Period covers. `latest` is the last day in the data.
export function periodRange(p: Period, latest: string): Range {
  switch (p.kind) {
    case 'year':
      return presetRange(p.type, latest, p.year)
    case 'month': {
      const y = Number(p.month!.slice(0, 4)), m = Number(p.month!.slice(5, 7))
      return { from: day(y, m, 1), to: day(y, m, lastDay(y, m)) }
    }
    case 'custom':
      return { from: p.from, to: p.to }
    default:
      return {}
  }
}

// The text on the picker button.
export function periodLabel(p: Period): string {
  switch (p.kind) {
    case 'year': return yearLabel(p.year!, p.type)
    case 'month': return monthLabel(p.month!)
    case 'custom': return p.from || p.to ? `${p.from ?? '…'} – ${p.to ?? '…'}` : 'Custom range'
    default: return 'All time'
  }
}

// ---------- Period names written as text ("Q1 FY25", "Jan-24", "2023") ----------

const MONTH_WORDS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const monthNumber = (word: string) =>
  MONTH_WORDS.findIndex((m) => word === m || word === m.slice(0, 3) || (word === 'sept' && m === 'september')) + 1

// A number that sorts a quarter, month or year by time, or null for any other text.
export function timeRank(label: string): number | null {
  const words = label
    .trim()
    .toLowerCase()
    .replace(/(fy\s*'?\d{2,4})\s*[-–/]\s*\d{2,4}/, '$1') // "FY 2023–24" is the year 2023
    .replace(/fy/, ' fy ')
    .split(/[\s\-–_/.,'’]+/)
    .filter(Boolean)
  let year: number | undefined
  let part: number | undefined // month number, or the last month of a quarter
  let fy = false
  const short: number[] = []
  for (const word of words) {
    if (word === 'fy') fy = true
    else if (/^q[1-4]$/.test(word)) part = Number(word[1]) * 3
    else if (monthNumber(word)) part = monthNumber(word)
    else if (/^(19|20)\d\d$/.test(word)) year = Number(word)
    else if (/^\d\d$/.test(word)) short.push(Number(word))
    else return null
  }
  const [n] = short
  if (short.length > 1) return null
  if (n !== undefined) {
    if (year === undefined && (fy || part !== undefined)) year = 2000 + n // "Jan-24", "Q1 FY25"
    else if (year !== undefined && part === undefined && n >= 1 && n <= 12) part = n // "2024-03"
    else if (year === undefined || n !== (year + 1) % 100) return null // else "2023-24"
  }
  return year === undefined && part === undefined ? null : (year ?? 0) * 100 + (part ?? 0)
}

// "Other" and "Earlier" are folded groups, not periods of their own.
export const isFolded = (label: string) => label === 'Other' || label === 'Earlier'

// The labels oldest first, when every one of them names a period; otherwise null.
export function timeOrder(labels: string[]): string[] | null {
  const named = labels.filter((l) => !isFolded(l))
  if (named.length < 2 || named.some((l) => timeRank(l) === null)) return null
  return named.sort((a, b) => timeRank(a)! - timeRank(b)!)
}

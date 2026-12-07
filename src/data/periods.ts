// Date ranges for the top-bar picker. "Today" and "This month" are measured from the LAST day
// in the data, not from the real calendar, because an uploaded file is usually old.

export type Preset = 'all' | 'today' | 'month' | 'quarter' | 'year' | 'fy' | 'custom'

export const PRESETS: { id: Preset; label: string }[] = [
  { id: 'all', label: 'All time' },
  { id: 'today', label: 'Today' },
  { id: 'month', label: 'This month' },
  { id: 'quarter', label: 'This quarter' },
  { id: 'year', label: 'Calendar year' },
  { id: 'fy', label: 'Financial year' },
  { id: 'custom', label: 'Custom' },
]

// The financial year starts in April (India, UK). Change this number for a January start.
const FY_START_MONTH: number = 4

export type Range = { from?: string; to?: string }

const pad = (n: number) => String(n).padStart(2, '0')
const day = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
// Last day of a month (month is 1–12): day 0 of the next month.
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

// The financial year that holds an ISO day, named by the year it starts in (FY 2023–24 = 2023).
const fyOf = (iso: string) => (Number(iso.slice(5, 7)) >= FY_START_MONTH ? Number(iso.slice(0, 4)) : Number(iso.slice(0, 4)) - 1)

// Years to offer in the year picker, newest first: every calendar or financial year the data touches.
export function yearsBetween(min: string, max: number | string, type: 'year' | 'fy'): number[] {
  const [a, b] = type === 'year' ? [Number(min.slice(0, 4)), Number(String(max).slice(0, 4))] : [fyOf(min), fyOf(String(max))]
  return Array.from({ length: b - a + 1 }, (_, i) => b - i)
}

// "2023" for a calendar year, "FY 2023–24" for a financial year.
export const yearLabel = (y: number, type: 'year' | 'fy') =>
  type === 'year' || FY_START_MONTH === 1 ? String(y) : `FY ${y}–${String(y + 1).slice(2)}`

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

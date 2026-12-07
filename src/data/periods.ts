// Date ranges for the top-bar picker. "Today" and "This month" are measured from the LAST day
// in the data, not from the real calendar, because an uploaded file is usually old.

export type Preset = 'all' | 'today' | 'month' | 'quarter' | 'fy' | 'lastfy' | 'custom'

export const PRESETS: { id: Preset; label: string }[] = [
  { id: 'all', label: 'All time' },
  { id: 'today', label: 'Today' },
  { id: 'month', label: 'This month' },
  { id: 'quarter', label: 'This quarter' },
  { id: 'fy', label: 'Financial year' },
  { id: 'lastfy', label: 'Last FY' },
  { id: 'custom', label: 'Custom' },
]

// The financial year starts in April (India, UK). Change this number for a January start.
const FY_START_MONTH: number = 4

export type Range = { from?: string; to?: string }

const pad = (n: number) => String(n).padStart(2, '0')
const day = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
// Last day of a month (month is 1–12): day 0 of the next month.
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

// The first and last day (ISO strings) of a preset, counted back from `anchor` (an ISO day).
export function presetRange(preset: Preset, anchor: string): Range {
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
    case 'fy':
    case 'lastfy': {
      // The year the current FY started in, minus one more for the last FY.
      const start = (m >= FY_START_MONTH ? y : y - 1) - (preset === 'lastfy' ? 1 : 0)
      const endMonth = FY_START_MONTH === 1 ? 12 : FY_START_MONTH - 1
      const endYear = FY_START_MONTH === 1 ? start : start + 1
      return { from: day(start, FY_START_MONTH, 1), to: day(endYear, endMonth, lastDay(endYear, endMonth)) }
    }
    default:
      return {} // 'all' and 'custom' are not worked out here
  }
}

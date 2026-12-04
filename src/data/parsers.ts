// Pure helpers that read messy text values. No React in here.

// ---------- Text ----------

// Non-breaking spaces, zero-width characters and repeated spaces -> one normal space
export function normalizeText(value: string): string {
  return value
    .replace(/[   ​﻿]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// "JoinDate" / "join_date" / "Join-Date" -> ["join", "date"]
export function tokenize(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

// Text that really means "no value"
const MISSING_TOKENS = new Set([
  'na', 'n/a', 'n.a.', 'n.a', '#n/a', 'nan', 'null', 'nil', '-', '--', '---',
  '—', '–', '?', '??', '#null!', '#div/0!', '#value!', '#ref!', '#name?',
  '#num!', 'missing', 'not available', 'undefined',
])

export function isMissingToken(value: string): boolean {
  return MISSING_TOKENS.has(value.trim().toLowerCase())
}

// ---------- Numbers ----------

export type ParsedNumber = {
  value: number
  plain: boolean // true if it was already a plain number like 1200 or 3.5
  unit?: string
  currency?: string
  percent?: boolean
}

const CURRENCY_NAMES: Record<string, string> = {
  '₹': '₹', rs: '₹', inr: '₹', '$': '$', usd: '$', '€': '€', eur: '€',
  '£': '£', gbp: '£', '¥': '¥',
}

function currencyOf(token: string): string | undefined {
  return CURRENCY_NAMES[token.toLowerCase().replace(/\.$/, '')]
}

// "1,234.56"  "1,23,456" (Indian)  "1.234,56" (European)  "1 234"  "78,5"
function parseCore(core: string): number | null {
  let c = core.trim()

  if (/^\d{1,3}( \d{3})+(\.\d+)?$/.test(c)) c = c.replace(/ /g, '')
  if (/\s/.test(c)) return null

  if (/^\d+$/.test(c) || /^\d*\.\d+$/.test(c)) return Number(c)

  const lastComma = c.lastIndexOf(',')
  const lastDot = c.lastIndexOf('.')

  if (lastComma >= 0 && lastDot >= 0) {
    if (lastDot > lastComma) {
      // 1,234.56 or 1,23,456.78
      return /^\d{1,3}(,\d{2,3})*\.\d+$/.test(c)
        ? Number(c.replace(/,/g, ''))
        : null
    }
    // 1.234,56
    return /^\d{1,3}(\.\d{3})*,\d+$/.test(c)
      ? Number(c.replace(/\./g, '').replace(',', '.'))
      : null
  }

  if (lastComma >= 0) {
    // 1,234 / 12,34,567 -> thousands separators
    if (/^\d{1,3}(,\d{3})+$/.test(c) || /^\d{1,2}(,\d{2})*,\d{3}$/.test(c)) {
      return Number(c.replace(/,/g, ''))
    }
    // 78,5 -> decimal comma
    if (/^\d+,\d{1,2}$/.test(c)) return Number(c.replace(',', '.'))
    return null
  }

  if (lastDot >= 0) {
    // 1.234.567 -> thousands separators
    if (/^\d{1,3}(\.\d{3}){2,}$/.test(c)) return Number(c.replace(/\./g, ''))
  }

  return null
}

const MULTIPLIERS: Record<string, number> = {
  k: 1e3, K: 1e3, M: 1e6, B: 1e9, bn: 1e9,
  cr: 1e7, crore: 1e7, crores: 1e7,
  lac: 1e5, lacs: 1e5, lakh: 1e5, lakhs: 1e5,
}

// Reads things like  ₹1,23,456   $1,200.50   (500)   45%   1.2K   12 kg   78,5
export function parseNumber(input: string): ParsedNumber | null {
  let s = input.trim()
  if (s === '') return null

  // Already a plain number
  if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) {
    // "007" is a code, not the number 7
    if (/^[-+]?0\d/.test(s) && !s.includes('.')) return null
    const n = Number(s)
    return Number.isFinite(n) ? { value: n, plain: true } : null
  }

  let negative = false

  if (/^\(.+\)$/.test(s)) {
    negative = true
    s = s.slice(1, -1).trim()
  }
  if (/^[-−–]/.test(s)) {
    negative = true
    s = s.slice(1).trim()
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim()
  }
  if (/[-−–]$/.test(s)) {
    negative = true
    s = s.slice(0, -1).trim()
  }

  let currency: string | undefined
  const prefix = s.match(/^(₹|\$|€|£|¥|rs\.?|inr|usd|eur|gbp)\s*/i)
  if (prefix) {
    currency = currencyOf(prefix[1])
    s = s.slice(prefix[0].length)
    if (/^[-−–]/.test(s)) {
      negative = true
      s = s.slice(1).trim()
    }
  }

  let percent = false
  let unit: string | undefined
  let multiplier = 1
  let core = s

  const suffix = s.match(/^(.*?\d)\s*([^\d\s.,][^\d]*)$/)
  if (suffix) {
    core = suffix[1]
    const tail = suffix[2].trim()

    if (tail === '%') {
      percent = true
    } else if (tail in MULTIPLIERS) {
      // 1.2K  3M  2B
      multiplier = MULTIPLIERS[tail]
    } else if (tail.length >= 2 && tail.toLowerCase() in MULTIPLIERS) {
      // 1.5 Cr   10 lakh
      multiplier = MULTIPLIERS[tail.toLowerCase()]
    } else if (currencyOf(tail)) {
      currency = currency ?? currencyOf(tail)
    } else if (/^[A-Za-z°µ²³/]{1,8}\.?$/.test(tail)) {
      unit = tail.replace(/\.$/, '')
    } else {
      return null
    }
  }

  const value = parseCore(core)
  if (value === null || !Number.isFinite(value)) return null

  return {
    value: (negative ? -1 : 1) * value * multiplier,
    plain: false,
    unit,
    currency,
    percent: percent || undefined,
  }
}

// ---------- Booleans ----------

const TRUE_WORDS = new Set(['true', 't', 'yes', 'y', '1', 'on'])
const FALSE_WORDS = new Set(['false', 'f', 'no', 'n', '0', 'off'])

export function parseBoolean(value: string): boolean | null {
  const v = value.trim().toLowerCase()
  if (TRUE_WORDS.has(v)) return true
  if (FALSE_WORDS.has(v)) return false
  return null
}

// ---------- Dates ----------

export type DateParts = {
  y: number
  m: number
  d: number
  h: number
  mi: number
  s: number
  hasTime: boolean
  format?: string
}

export type DateOrder = 'dmy' | 'mdy'

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4,
  april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11,
  november: 11, dec: 12, december: 12,
}

function validDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false
  if (y < 1000 || y > 2999) return false
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate()
}

function fixYear(y: number, digits: number): number {
  if (digits > 2) return y
  return y < 50 ? 2000 + y : 1900 + y
}

const TIME =
  '(?:[T\\s,]+(\\d{1,2}):(\\d{2})(?::(\\d{2})(?:\\.\\d+)?)?\\s*(am|pm)?)?\\s*(?:z|[+-]\\d{2}:?\\d{2})?'

const RE_ISO = new RegExp(`^(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})${TIME}$`, 'i')
const RE_NUMERIC = new RegExp(`^(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{2}|\\d{4})${TIME}$`, 'i')
const RE_D_MON_Y = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-/.]+([a-z]{3,9})\\.?[\\s\\-/.,]+(\\d{2}|\\d{4})${TIME}$`, 'i')
const RE_MON_D_Y = new RegExp(`^([a-z]{3,9})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{2}|\\d{4})${TIME}$`, 'i')
const RE_MON_Y = /^([a-z]{3,9})\.?[\s\-/,]+(\d{4})$/i
const RE_YM = /^(\d{4})[-/](\d{1,2})$/
const RE_COMPACT = /^(\d{4})(\d{2})(\d{2})$/

type Time = { h: number; mi: number; s: number; hasTime: boolean; ok: boolean }

function timeParts(h?: string, mi?: string, s?: string, ap?: string): Time {
  if (h === undefined) return { h: 0, mi: 0, s: 0, hasTime: false, ok: true }
  let hh = Number(h)
  const mm = Number(mi)
  const ss = s ? Number(s) : 0
  if (ap) {
    if (hh < 1 || hh > 12) return { h: 0, mi: 0, s: 0, hasTime: false, ok: false }
    hh = (hh % 12) + (ap.toLowerCase() === 'pm' ? 12 : 0)
  }
  const ok = hh <= 23 && mm <= 59 && ss <= 59
  return { h: hh, mi: mm, s: ss, hasTime: true, ok }
}

function build(y: number, m: number, d: number, t: Time, format: string): DateParts | null {
  return validDate(y, m, d) && t.ok
    ? { y, m, d, h: t.h, mi: t.mi, s: t.s, hasTime: t.hasTime, format }
    : null
}

// Reads a date written as text. `order` decides 03/04/2021 (day first or month first).
export function parseDateString(
  input: string,
  order: DateOrder = 'dmy',
  allowCompact = false
): DateParts | null {
  const s = input.trim()
  if (s.length < 6 && !RE_YM.test(s)) return null

  let m = s.match(RE_ISO)
  if (m) {
    return build(Number(m[1]), Number(m[2]), Number(m[3]), timeParts(m[4], m[5], m[6], m[7]), 'YYYY-MM-DD')
  }

  m = s.match(RE_NUMERIC)
  if (m) {
    const a = Number(m[1])
    const b = Number(m[2])
    const y = fixYear(Number(m[3]), m[3].length)
    const [mo, d] = order === 'dmy' ? [b, a] : [a, b]
    return build(y, mo, d, timeParts(m[4], m[5], m[6], m[7]), order === 'dmy' ? 'DD/MM/YYYY' : 'MM/DD/YYYY')
  }

  m = s.match(RE_D_MON_Y)
  if (m) {
    const mo = MONTHS[m[2].toLowerCase()]
    if (!mo) return null
    const y = fixYear(Number(m[3]), m[3].length)
    return build(y, mo, Number(m[1]), timeParts(m[4], m[5], m[6], m[7]), '15 Mar 2024')
  }

  m = s.match(RE_MON_D_Y)
  if (m) {
    const mo = MONTHS[m[1].toLowerCase()]
    if (!mo) return null
    const y = fixYear(Number(m[3]), m[3].length)
    return build(y, mo, Number(m[2]), timeParts(m[4], m[5], m[6], m[7]), 'Mar 15, 2024')
  }

  m = s.match(RE_MON_Y)
  if (m) {
    const mo = MONTHS[m[1].toLowerCase()]
    return mo ? build(Number(m[2]), mo, 1, timeParts(), 'Mar 2024') : null
  }

  m = s.match(RE_YM)
  if (m) return build(Number(m[1]), Number(m[2]), 1, timeParts(), 'YYYY-MM')

  if (allowCompact) {
    m = s.match(RE_COMPACT)
    if (m) {
      const y = Number(m[1])
      if (y >= 1900 && y <= 2100) {
        return build(y, Number(m[2]), Number(m[3]), timeParts(), 'YYYYMMDD')
      }
    }
  }

  return null
}

// Looks at all the 03/04/2021-style values and decides: day first or month first?
export function detectDateOrder(samples: string[]): {
  order: DateOrder
  ambiguous: boolean
  mixed: boolean
} {
  let dayFirst = 0
  let monthFirst = 0
  let numeric = 0

  for (const sample of samples) {
    const m = sample.trim().match(RE_NUMERIC)
    if (!m) continue
    numeric += 1
    if (Number(m[1]) > 12) dayFirst += 1
    if (Number(m[2]) > 12) monthFirst += 1
  }

  if (numeric === 0) return { order: 'dmy', ambiguous: false, mixed: false }
  if (dayFirst > 0 && monthFirst > 0) {
    return { order: dayFirst >= monthFirst ? 'dmy' : 'mdy', ambiguous: false, mixed: true }
  }
  if (dayFirst > 0) return { order: 'dmy', ambiguous: false, mixed: false }
  if (monthFirst > 0) return { order: 'mdy', ambiguous: false, mixed: false }
  return { order: 'dmy', ambiguous: true, mixed: false }
}

// Excel date numbers (days since 1900). Only accepts 1927 – 2118 so that
// ordinary numbers such as 1..31 or 450 are never mistaken for dates.
export function excelSerialToParts(serial: number): DateParts | null {
  if (!Number.isFinite(serial) || serial < 10000 || serial > 80000) return null
  const ms = Math.round(serial * 86400000)
  const d = new Date(Date.UTC(1899, 11, 30) + ms)
  const hasTime = Math.abs(serial - Math.floor(serial)) > 1e-9
  return {
    y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(),
    h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), hasTime,
  }
}

// Same conversion, but for numbers that come from a cell Excel itself marks as a date
export function excelDateCellToParts(serial: number): DateParts | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null
  const ms = Math.round(serial * 86400000)
  const d = new Date(Date.UTC(1899, 11, 30) + ms)
  const hasTime = Math.abs(serial - Math.floor(serial)) > 1e-9
  return {
    y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(),
    h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), hasTime,
  }
}

// 10-digit seconds or 13-digit milliseconds since 1970
export function unixToParts(value: number): DateParts | null {
  if (!Number.isFinite(value)) return null
  let ms: number
  if (value >= 9.4e8 && value <= 4.1e9) ms = value * 1000
  else if (value >= 9.4e11 && value <= 4.1e12) ms = value
  else return null
  const d = new Date(ms)
  return {
    y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(),
    h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), hasTime: true,
  }
}

const p2 = (n: number) => String(n).padStart(2, '0')

export function formatISO(parts: DateParts, withTime: boolean, withSeconds: boolean): string {
  const date = `${String(parts.y).padStart(4, '0')}-${p2(parts.m)}-${p2(parts.d)}`
  if (!withTime) return date
  return withSeconds
    ? `${date} ${p2(parts.h)}:${p2(parts.mi)}:${p2(parts.s)}`
    : `${date} ${p2(parts.h)}:${p2(parts.mi)}`
}

// "2024-03-15" or "2024-03-15 10:30[:45]" -> milliseconds (UTC), or null
export function isoToTime(iso: string): number | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2})(?::(\d{2}))?)?$/)
  if (!m) return null
  return Date.UTC(
    Number(m[1]), Number(m[2]) - 1, Number(m[3]),
    m[4] ? Number(m[4]) : 0, m[5] ? Number(m[5]) : 0, m[6] ? Number(m[6]) : 0
  )
}

// ---------- Similar-text helper (for typos in labels) ----------

// Number of single-letter edits between two words (gives up above `max`)
export function levenshtein(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      const v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost)
      row.push(v)
      if (v < best) best = v
    }
    if (best > max) return max + 1
    prev = row
  }
  return prev[b.length]
}

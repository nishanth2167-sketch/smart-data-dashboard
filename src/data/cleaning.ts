import type { DataRow } from '../profiling'
import {
  detectDateOrder,
  excelSerialToParts,
  formatISO,
  isMissingToken,
  levenshtein,
  normalizeText,
  parseBoolean,
  parseDateString,
  parseNumber,
  tokenize,
  unixToParts,
  type DateParts,
  type ParsedNumber,
} from './parsers'
import {
  CODE_WORDS,
  DATE_WORDS,
  ID_WORDS,
  NUMERIC_DATE_WORDS,
  detectSemanticType,
  type ColumnKind,
} from './semantic'

// ---------- Types ----------

export type Cell = string | number | boolean | null | undefined

// What the file reader hands over: a plain grid of cells plus a few facts.
export type RawTable = {
  matrix: Cell[][]
  delimiter?: string
  encoding?: string
  sheetName?: string
  otherSheets?: string[]
  mergedFilled?: number
  decodeIssues?: number
  truncatedFrom?: number
}

export type StepKind = 'fix' | 'info' | 'warning'

export type CleaningStep = {
  kind: StepKind
  title: string
  detail?: string
  count: number
  noun: string // "cells", "rows", "columns"...
  column?: string
}

export type CellChange = {
  column: string
  row: number // row number in the original file
  before: string
  after: string
  reason: string
}

export type CleaningReport = {
  fileName: string
  sheetName?: string
  delimiter?: string
  rowsRead: number
  columnsRead: number
  rowsKept: number
  columnsKept: number
  steps: CleaningStep[]
  changes: CellChange[]
  fixCount: number
  cellsFixed: number
  warningCount: number
  rawPreview: { header: string[]; rows: string[][] }
}

export type CleanedColumn = {
  name: string
  kind: ColumnKind
  semantic: string
  notes: string[]
  unit?: string
  currency?: string
  percent?: boolean
}

export type CleanedDataset = {
  rows: DataRow[]
  columns: CleanedColumn[]
  report: CleaningReport
}

// ---------- Report builder ----------

const MAX_CHANGES = 160
const TYPO_SHARE = 0.02 // a typo has under 2% of its label's rows; a label with over 2% of all rows is real
const MAX_EXAMPLES_PER_KEY = 4
const MAX_ROWS = 500_000

class Log {
  steps: CleaningStep[] = []
  changes: CellChange[] = []
  private perKey = new Map<string, number>()

  step(
    kind: StepKind,
    title: string,
    count: number,
    noun: string,
    detail?: string,
    column?: string
  ) {
    if (count <= 0) return
    this.steps.push({ kind, title, count, noun, detail, column })
  }

  change(column: string, row: number, before: string, after: string, reason: string) {
    if (this.changes.length >= MAX_CHANGES) return
    const key = `${reason}|${column}`
    const used = this.perKey.get(key) ?? 0
    if (used >= MAX_EXAMPLES_PER_KEY) return
    this.perKey.set(key, used + 1)
    this.changes.push({ column, row, before, after, reason })
  }
}

// ---------- Small helpers ----------

const isBlank = (c: Cell): boolean =>
  c === null || c === undefined || (typeof c === 'string' && c.trim() === '')

const asText = (c: Cell): string =>
  c === null || c === undefined ? '' : typeof c === 'boolean' ? (c ? 'True' : 'False') : String(c)

const shorten = (s: string, max = 28) => (s.length > max ? `${s.slice(0, max - 1)}…` : s)

const quoted = (s: string) => `"${shorten(s)}"`

const list = (items: string[], max = 4) =>
  items.slice(0, max).join(', ') + (items.length > max ? ', …' : '')

const SUMMARY_ROW = /^(grand\s*total|sub\s*-?\s*total|totals?|overall|sum|average|mean)\s*[:-]?$/i

const FOOTNOTE = /^(\*|source\b|sources\b|note\b|notes\b|n\.b\.|nb:|generated\b|printed\b|prepared\b|report\b)/i

// ---------- Finding the header ----------

function findHeaderRow(rows: Cell[][]): { index: number; hasHeader: boolean } {
  const scan = rows.slice(0, 40)
  const filled = scan.map((r) => r.filter((c) => !isBlank(c)).length)
  const maxFilled = Math.max(...filled, 1)
  const need = Math.max(1, Math.ceil(0.6 * maxFilled))

  for (let i = 0; i < scan.length; i++) {
    if (filled[i] < need) continue

    const cells = scan[i].filter((c) => !isBlank(c))
    const texts = cells.map((c) => normalizeText(asText(c)))

    // The same text in every cell is a repeated title, not column names
    if (texts.length > 1 && new Set(texts.map((t) => t.toLowerCase())).size === 1) continue
    const textual = cells.filter(
      (c) => typeof c === 'string' && parseNumber(c) === null
    ).length

    // A row that is mostly text is a header; mostly numbers means "no header"
    if (textual / cells.length >= 0.6) return { index: i, hasHeader: true }

    // A row of years (2021, 2022, ...) with a label is a header too
    const distinct = new Set(texts.map((t) => t.toLowerCase())).size === texts.length
    const years = texts.filter((t) => /^(19|20)\d{2}$/.test(t)).length
    if (distinct && textual >= 1 && years >= 2) return { index: i, hasHeader: true }

    return { index: i, hasHeader: false }
  }

  return { index: 0, hasHeader: true }
}

function buildHeaders(cells: Cell[]): {
  names: string[]
  emptyCount: number
  duplicateCount: number
} {
  const names: string[] = []
  const seen = new Map<string, number>()
  let emptyCount = 0
  let duplicateCount = 0

  cells.forEach((cell, i) => {
    let name = isBlank(cell) ? '' : normalizeText(asText(cell))
    if (name === '') {
      name = `Column ${i + 1}`
      emptyCount += 1
    }

    const key = name.toLowerCase()
    const times = seen.get(key) ?? 0
    seen.set(key, times + 1)

    if (times > 0) {
      duplicateCount += 1
      name = `${name} (${times + 1})`
    }
    names.push(name)
  })

  return { names, emptyCount, duplicateCount }
}

// ---------- Label tidying (categories) ----------

const labelKey = (raw: string): string => {
  const k = raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '')
  return k === '' ? raw.toLowerCase() : k
}

function tidyLabels(
  name: string,
  values: (string | null)[],
  source: number[],
  log: Log,
  notes: string[]
): (string | null)[] {
  // Count every spelling, grouped by its "key" (ignoring case, spaces, dots...)
  const byKey = new Map<string, Map<string, number>>()
  const totals = new Map<string, number>()
  let filled = 0

  for (const v of values) {
    if (v === null) continue
    filled += 1
    const key = labelKey(v)
    let spellings = byKey.get(key)
    if (!spellings) {
      spellings = new Map()
      byKey.set(key, spellings)
    }
    spellings.set(v, (spellings.get(v) ?? 0) + 1)
    totals.set(key, (totals.get(key) ?? 0) + 1)
  }

  // m / f next to male / female
  const mergeInto = new Map<string, string>()
  if (byKey.has('male') && byKey.has('m')) mergeInto.set('m', 'male')
  if (byKey.has('female') && byKey.has('f')) mergeInto.set('f', 'female')

  // Likely typos: a rare spelling one edit away (two for 8+ letters) from exactly one much more
  // common label. Two common labels ("East", "West") or two short codes ("NY", "NJ") never merge.
  const typoKeys = new Set<string>()
  if (byKey.size <= 200) {
    const common = (k: string) => totals.get(k)! > filled * TYPO_SHARE
    for (const r of byKey.keys()) {
      if (mergeInto.has(r) || common(r)) continue
      const rTotal = totals.get(r)!
      const maxEdits = r.length >= 8 ? 2 : 1
      const matches = [...byKey.keys()].filter((c) =>
        c !== r && !mergeInto.has(c) &&
        rTotal < totals.get(c)! * TYPO_SHARE && // the target has over 50 times the rows
        !(r.length <= 3 && c.length <= 3) &&
        !(/\d/.test(r) && /\d/.test(c)) && // A1 vs A2 are different things
        levenshtein(r, c, maxEdits) <= maxEdits)
      if (matches.length === 1) { // two possible targets: leave it alone
        mergeInto.set(r, matches[0])
        typoKeys.add(r)
      }
    }
  }

  const resolve = (key: string): string => {
    let k = key
    for (let i = 0; i < 5 && mergeInto.has(k); i++) k = mergeInto.get(k)!
    return k
  }

  // The most common spelling of each final group is the one we keep
  const canonical = new Map<string, string>()
  const finalCounts = new Map<string, Map<string, number>>()
  for (const [key, spellings] of byKey) {
    const finalKey = resolve(key)
    let m = finalCounts.get(finalKey)
    if (!m) {
      m = new Map()
      finalCounts.set(finalKey, m)
    }
    for (const [raw, n] of spellings) m.set(raw, (m.get(raw) ?? 0) + n)
  }
  for (const [finalKey, spellings] of finalCounts) {
    let bestRaw = ''
    let bestN = -1
    for (const [raw, n] of spellings) {
      if (n > bestN) {
        bestRaw = raw
        bestN = n
      }
    }
    canonical.set(finalKey, bestRaw)
  }

  let caseFixes = 0
  let typoFixes = 0
  const caseExamples: string[] = []
  const typoExamples: string[] = []
  const typoSpellings: string[] = []

  const out = values.map((v, i) => {
    if (v === null) return null
    const key = labelKey(v)
    const target = canonical.get(resolve(key)) ?? v

    if (target !== v) {
      const pair = `${v} → ${target}`
      if (typoKeys.has(key)) {
        typoFixes += 1
        if (!typoExamples.includes(pair)) typoExamples.push(pair)
        if (!typoSpellings.includes(v)) typoSpellings.push(v)
        log.change(name, source[i], v, target, 'Fixed a likely typo')
      } else {
        caseFixes += 1
        if (!caseExamples.includes(pair)) caseExamples.push(pair)
        log.change(name, source[i], v, target, 'Unified spelling')
      }
    }
    return target
  })

  if (caseFixes > 0) {
    log.step('fix', `Unified inconsistent labels in ${quoted(name)}`, caseFixes, 'cells', list(caseExamples), name)
    notes.push(`Unified ${caseFixes} inconsistent labels`)
  }
  if (typoFixes > 0) {
    const n = typoSpellings.length
    log.step('fix', `${name}: ${n} ${n === 1 ? 'spelling' : 'spellings'} fixed (${list(typoSpellings, 8)})`, typoFixes, 'cells', `${list(typoExamples)} (worth a quick check)`, name)
    notes.push(`Fixed ${typoFixes} likely typos`)
  }

  return out
}

// ---------- Working out what a column is ----------

type Inferred = {
  kind: ColumnKind
  values: unknown[]
  currency?: string
  percent?: boolean
  unit?: string
  notes: string[]
}

function topKey(map: Map<string, number>): [string, number] | null {
  let best: [string, number] | null = null
  for (const [k, n] of map) if (!best || n > best[1]) best = [k, n]
  return best
}

function inferColumn(
  name: string,
  cells: Cell[],
  source: number[],
  log: Log
): Inferred {
  const n = cells.length
  const present: number[] = []
  for (let i = 0; i < n; i++) if (cells[i] !== null && cells[i] !== undefined) present.push(i)

  if (present.length === 0) {
    return { kind: 'Empty', values: new Array(n).fill(null), notes: [] }
  }

  const m = present.length
  const tokens = tokenize(name)
  const notes: string[] = []
  const strs: string[] = new Array(n).fill('')
  for (const i of present) strs[i] = asText(cells[i]).trim()

  const distinctExact = new Set<string>()
  const distinctLower = new Set<string>()
  const distinctKeys = new Set<string>()
  for (const i of present) {
    distinctExact.add(strs[i])
    distinctLower.add(strs[i].toLowerCase())
    distinctKeys.add(labelKey(strs[i]))
  }

  const asStrings = (): (string | null)[] =>
    cells.map((c, i) => (c === null || c === undefined ? null : strs[i]))

  // ----- Codes that look like numbers (phone, zip...) -----
  if (
    tokens.some((t) => CODE_WORDS.includes(t)) &&
    present.filter((i) => /^[+\d][\d\s\-().]{4,}$/.test(strs[i])).length / m >= 0.9
  ) {
    notes.push('Treated as a code, not a quantity')
    return { kind: 'ID', values: asStrings(), notes }
  }

  // ----- Yes / No -----
  {
    let yes = 0
    let no = 0
    let other = 0
    for (const i of present) {
      const b = parseBoolean(strs[i])
      if (b === null) other += 1
      else if (b) yes += 1
      else no += 1
    }

    if (other === 0 && yes > 0 && no > 0) {
      const trueFalseStyle = ['true', 'false', 't', 'f'].some((w) => distinctLower.has(w))
      const yesLabel = trueFalseStyle ? 'True' : 'Yes'
      const noLabel = trueFalseStyle ? 'False' : 'No'
      let standardised = 0

      const values = cells.map((c, i) => {
        if (c === null || c === undefined) return null
        const label = parseBoolean(strs[i]) ? yesLabel : noLabel
        if (label !== strs[i]) {
          standardised += 1
          log.change(name, source[i], strs[i], label, 'Standardised yes/no answers')
        }
        return label
      })

      const numericFlags = [...distinctLower].every((v) => v === '0' || v === '1')
      if (numericFlags) {
        log.step('info', `Read ${quoted(name)} as ${yesLabel}/${noLabel} (1 = ${yesLabel}, 0 = ${noLabel})`, m, 'cells', undefined, name)
        notes.push(`0/1 read as ${yesLabel}/${noLabel}`)
      } else if (standardised > 0) {
        log.step('fix', `Standardised yes/no answers in ${quoted(name)}`, standardised, 'cells', `All written as ${yesLabel} / ${noLabel}`, name)
        notes.push(`Standardised ${standardised} yes/no answers`)
      }
      return { kind: 'Boolean', values, notes }
    }
  }

  // ----- Dates -----
  const dateHint = tokens.some((t) => DATE_WORDS.includes(t))
  const numericDateHint = tokens.some((t) => NUMERIC_DATE_WORDS.includes(t))
  const yearHint = tokens.includes('year') || tokens.includes('yr')

  {
    // (a) text dates
    const textual = present.filter((i) => typeof cells[i] === 'string')
    if (textual.length >= m * 0.9) {
      const order = detectDateOrder(textual.map((i) => strs[i]))
      const parsed: (DateParts | null)[] = new Array(n).fill(null)
      let ok = 0
      for (const i of present) {
        const p = parseDateString(strs[i], order.order, dateHint)
        if (p) {
          parsed[i] = p
          ok += 1
        }
      }
      if (ok / m >= 0.9) return finishDates(name, cells, strs, parsed, source, log, order, notes)
    }

    // (b) numbers that are really Excel date numbers / unix timestamps / years
    if (numericDateHint || yearHint) {
      const nums: (number | null)[] = new Array(n).fill(null)
      let numeric = 0
      for (const i of present) {
        const p = typeof cells[i] === 'number' ? { value: cells[i] as number, plain: true } : parseNumber(strs[i])
        if (p && p.plain) {
          nums[i] = p.value
          numeric += 1
        }
      }

      if (numeric / m >= 0.9) {
        const tryParts = (conv: (v: number) => DateParts | null, label: string) => {
          const parsed: (DateParts | null)[] = new Array(n).fill(null)
          let ok = 0
          for (const i of present) {
            const v = nums[i]
            const p = v === null ? null : conv(v)
            if (p) {
              parsed[i] = { ...p, format: label }
              ok += 1
            }
          }
          return ok / m >= 0.9 ? parsed : null
        }

        const asYear = yearHint
          ? tryParts((v) => (Number.isInteger(v) && v >= 1900 && v <= 2100 ? { y: v, m: 1, d: 1, h: 0, mi: 0, s: 0, hasTime: false } : null), 'Year')
          : null
        const parsed = asYear ?? (numericDateHint
          ? tryParts(excelSerialToParts, 'Excel date number') ?? tryParts(unixToParts, 'Unix timestamp')
          : null)

        if (parsed) {
          return finishDates(name, cells, strs, parsed, source, log, { order: 'dmy', ambiguous: false, mixed: false }, notes)
        }
      }
    }
  }

  // ----- Identifiers by name -----
  const lastToken = tokens[tokens.length - 1]
  const idByName =
    tokens.some((t) => ID_WORDS.includes(t)) ||
    (tokens.length >= 2 && ['no', 'num', 'number', 'nr'].includes(lastToken)) ||
    tokens.join('') === 'sno'
  if (idByName && (distinctExact.size / m >= 0.5 || distinctExact.size > 30)) {
    notes.push('Looks like an identifier')
    return { kind: 'ID', values: asStrings(), notes }
  }

  // ----- Numbers -----
  {
    const parsed: (ParsedNumber | null)[] = new Array(n).fill(null)
    let ok = 0
    let textualOk = 0
    let withUnit = 0
    let percentCount = 0
    const units = new Map<string, number>()
    const currencies = new Map<string, number>()

    for (const i of present) {
      const v = cells[i]
      const p: ParsedNumber | null =
        typeof v === 'number'
          ? Number.isFinite(v) ? { value: v, plain: true } : null
          : parseNumber(strs[i])
      if (!p) continue
      parsed[i] = p
      ok += 1
      if (!p.plain) textualOk += 1
      if (p.unit) {
        withUnit += 1
        const key = p.unit.toLowerCase()
        units.set(key, (units.get(key) ?? 0) + 1)
      }
      if (p.currency) currencies.set(p.currency, (currencies.get(p.currency) ?? 0) + 1)
      if (p.percent) percentCount += 1
    }

    let numericOk = ok / m >= 0.9
    let mixedUnits = false

    if (numericOk && withUnit > 0) {
      const top = topKey(units)
      if (top && top[1] / withUnit < 0.8) {
        numericOk = false
        mixedUnits = true
      }
    }

    if (numericOk) {
      const values = cells.map((_, i) => (parsed[i] ? parsed[i]!.value : null))

      // Things that weren't numbers become "missing"
      const bad = present.filter((i) => !parsed[i])
      if (bad.length > 0) {
        const examples = [...new Set(bad.map((i) => strs[i]))]
        log.step('fix', `Set unreadable values in ${quoted(name)} to missing`, bad.length, 'cells', `e.g. ${list(examples.map(quoted))} could not be read as numbers`, name)
        notes.push(`${bad.length} unreadable values set to missing`)
        for (const i of bad) log.change(name, source[i], strs[i], '(missing)', 'Not a valid number')
      }

      // Text like ₹1,23,456 turned into real numbers
      if (textualOk > 0) {
        const converted = present.filter((i) => parsed[i] && !parsed[i]!.plain)
        const examples = [...new Set(converted.map((i) => strs[i]))]
        log.step('fix', `Converted text to numbers in ${quoted(name)}`, converted.length, 'cells', `e.g. ${list(examples)}`, name)
        notes.push(`Converted ${converted.length} text values to numbers`)
        for (const i of converted) log.change(name, source[i], strs[i], String(parsed[i]!.value), 'Text read as a number')
      }

      const currencyTop = topKey(currencies)
      const unit = units.size > 0 ? topKey(units)![0] : undefined
      const percent = percentCount >= ok * 0.5

      if (currencies.size > 1) {
        log.step('warning', `Mixed currencies in ${quoted(name)}`, ok, 'cells', `Found ${[...currencies.keys()].join(' and ')}. Values were not converted between currencies.`, name)
      }
      if (unit) notes.push(`Unit: ${unit}`)
      if (percent) notes.push('Percentages')
      if (currencyTop) notes.push(`Currency: ${currencyTop[0]}`)

      // 1, 2, 3, 4 ... in order is a row number
      const nums = present.filter((i) => parsed[i]).map((i) => parsed[i]!.value)
      if (nums.length >= 5 && nums.every(Number.isInteger)) {
        let steps = 0
        for (let k = 1; k < nums.length; k++) if (nums[k] - nums[k - 1] === 1) steps += 1
        if (steps / (nums.length - 1) >= 0.95) {
          notes.push('Counts up row by row')
          return { kind: 'ID', values, notes }
        }
      }

      return {
        kind: 'Number',
        values,
        currency: currencyTop ? currencyTop[0] : undefined,
        percent: percent || undefined,
        unit,
        notes,
      }
    }

    if (mixedUnits) {
      log.step('info', `${quoted(name)} mixes different units`, ok, 'cells', `Found ${list([...units.keys()])}, so it was kept as text`, name)
    } else if (ok / m >= 0.5) {
      log.step('warning', `${quoted(name)} mixes numbers and text`, m - ok, 'cells', `${ok} of ${m} values are numbers, so the column was kept as text`, name)
    }
  }

  // ----- Text columns -----
  const labels = asStrings()

  if (distinctLower.size === 1 && m >= 2) {
    log.step('info', `${quoted(name)} has the same value in every row`, m, 'cells', `Always ${quoted(strs[present[0]])}, so it is not charted`, name)
    notes.push('Same value in every row')
    return { kind: 'Constant', values: labels, notes }
  }

  const looksLikeCode = m >= 20 && distinctExact.size / m >= 0.98 && present.every((i) => /^[A-Za-z]{0,6}[-_ #]?\d{3,}$/.test(strs[i]))
  if (looksLikeCode) {
    notes.push('Looks like an identifier')
    return { kind: 'ID', values: labels, notes }
  }

  const avgLength = present.reduce((s, i) => s + strs[i].length, 0) / m
  const repeats = distinctKeys.size < m
  const fewEnough = distinctKeys.size <= 50 || distinctKeys.size / m <= 0.5

  if (avgLength <= 40 && repeats && fewEnough) {
    const tidy = tidyLabels(name, labels, source, log, notes)
    return { kind: 'Category', values: tidy, notes }
  }

  notes.push(avgLength > 40 ? 'Long free text' : 'Mostly unique values')
  return { kind: 'Text', values: labels, notes }
}

function finishDates(
  name: string,
  cells: Cell[],
  strs: string[],
  parsed: (DateParts | null)[],
  source: number[],
  log: Log,
  order: { order: 'dmy' | 'mdy'; ambiguous: boolean; mixed: boolean },
  notes: string[]
): Inferred {
  let withTime = false
  let withSeconds = false
  for (const p of parsed) {
    if (!p) continue
    if (p.hasTime) withTime = true
    if (p.hasTime && p.s !== 0) withSeconds = true
  }

  const formats = new Map<string, number>()
  let converted = 0
  let slashDates = 0
  const bad: number[] = []

  const values = cells.map((c, i) => {
    if (c === null || c === undefined) return null
    const p = parsed[i]
    if (!p) {
      bad.push(i)
      return null
    }
    const iso = formatISO(p, withTime, withSeconds)
    if (p.format) formats.set(p.format, (formats.get(p.format) ?? 0) + 1)
    if (p.format === 'DD/MM/YYYY' || p.format === 'MM/DD/YYYY') slashDates += 1
    if (iso !== strs[i]) {
      converted += 1
      log.change(name, source[i], strs[i], iso, 'Date standardised')
    }
    return iso
  })

  const found = [...formats.keys()]
  if (converted > 0) {
    log.step('fix', `Standardised dates in ${quoted(name)}`, converted, 'cells',
      found.length > 1 ? `Found ${found.length} different formats: ${list(found)}` : `Written as ${found[0] ?? 'dates'}, now YYYY-MM-DD`, name)
    notes.push(`Standardised ${converted} dates`)
  }
  if (found.length > 1) notes.push(`${found.length} date formats unified`)

  if (order.mixed) {
    log.step('warning', `Mixed day/month order in ${quoted(name)}`, slashDates, 'cells', `Some dates look day-first and others month-first. Used ${order.order === 'dmy' ? 'DD/MM/YYYY' : 'MM/DD/YYYY'} (the majority).`, name)
  } else if (order.ambiguous && slashDates > 0) {
    log.step('warning', `Could not tell day from month in ${quoted(name)}`, slashDates, 'cells', 'Dates like 03/04/2024 can be read two ways. Assumed DD/MM/YYYY.', name)
    notes.push('Assumed DD/MM/YYYY')
  }

  if (bad.length > 0) {
    const examples = [...new Set(bad.map((i) => strs[i]))]
    log.step('fix', `Set invalid dates in ${quoted(name)} to missing`, bad.length, 'cells', `e.g. ${list(examples.map(quoted))}`, name)
    for (const i of bad) log.change(name, source[i], strs[i], '(missing)', 'Not a valid date')
    notes.push(`${bad.length} invalid dates set to missing`)
  }

  return { kind: 'Date', values, notes }
}

// ---------- Numbers worth a second look ----------

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

function checkNumbers(name: string, semantic: string, values: unknown[], log: Log, notes: string[]) {
  const nums = values.filter((v): v is number => typeof v === 'number')

  if (semantic === 'Age') {
    const impossible = nums.filter((v) => v < 0 || v > 120)
    if (impossible.length > 0) {
      log.step('warning', `Unrealistic values in ${quoted(name)}`, impossible.length, 'cells', `e.g. ${list([...new Set(impossible)].map(String))} (below 0 or above 120). Left as they are.`, name)
      notes.push(`${impossible.length} unrealistic values`)
    }
  }

  if (nums.length < 8) return
  const sorted = [...nums].sort((a, b) => a - b)
  const q1 = quantile(sorted, 0.25)
  const q3 = quantile(sorted, 0.75)
  const iqr = q3 - q1
  if (iqr <= 0) return

  const low = q1 - 1.5 * iqr
  const high = q3 + 1.5 * iqr
  const outliers = nums.filter((v) => v < low || v > high)
  if (outliers.length > 0) {
    const fmt = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 })
    log.step('info', `Possible outliers in ${quoted(name)}`, outliers.length, 'cells',
      `Outside the usual range ${fmt(low)} to ${fmt(high)}, e.g. ${list([...new Set(outliers)].slice(0, 3).map(fmt))}. Kept in the data.`, name)
    notes.push(`${outliers.length} possible outliers`)
  }
}

// ---------- The whole clean-up ----------

export function cleanTable(table: RawTable, fileName: string): CleanedDataset {
  const log = new Log()
  const original = table.matrix
  let rowsRead = table.truncatedFrom ?? original.length // ends up as data rows: no blank, title or header lines
  const columnsRead = original.reduce((w, r) => Math.max(w, r.length), 0)

  if (original.length === 0 || columnsRead === 0) {
    throw new Error('This file is empty.')
  }

  // Facts from the reader
  if (table.truncatedFrom && table.truncatedFrom > original.length) {
    log.step('warning', `Only the first ${original.length.toLocaleString('en-US')} rows were used`, table.truncatedFrom - original.length, 'rows',
      'Very large files are shortened so the dashboard stays fast.')
  }
  if (table.decodeIssues) {
    log.step('warning', 'Some characters could not be read', table.decodeIssues, 'characters', 'The file may not be saved as UTF-8, so a few letters may look odd.')
  }
  if (table.encoding && table.encoding !== 'UTF-8') {
    log.step('info', `Read the file as ${table.encoding}`, 1, 'file', 'The text encoding was detected automatically.')
  }
  if (table.sheetName) {
    const others = table.otherSheets ?? []
    log.step('info', `Used the sheet ${quoted(table.sheetName)}`, 1, 'sheet',
      others.length > 0 ? `Ignored ${others.length} other sheet${others.length > 1 ? 's' : ''}: ${list(others)}` : undefined)
  }
  if (table.mergedFilled) {
    log.step('fix', 'Filled in merged cells', table.mergedFilled, 'cells', 'Values from merged cells were copied into every row they cover.')
  }
  if (table.delimiter && table.delimiter !== ',') {
    const shown = table.delimiter === '\t' ? 'tab' : `"${table.delimiter}"`
    log.step('info', `Detected the separator ${shown}`, 1, 'file')
  }

  // 1. Tidy the grid ------------------------------------------------------
  let grid = original.map((cells, i) => ({
    cells: Array.from({ length: columnsRead }, (_, c) => cells[c] ?? null) as Cell[],
    source: i + 1,
  }))

  // trailing blank rows (like the end-of-file newline) are not worth reporting
  while (grid.length > 0 && grid[grid.length - 1].cells.every(isBlank)) {
    grid.pop()
    rowsRead -= 1
  }

  const beforeBlank = grid.length
  grid = grid.filter((r) => !r.cells.every(isBlank))
  log.step('fix', 'Removed empty rows', beforeBlank - grid.length, 'rows')
  rowsRead -= beforeBlank - grid.length

  if (grid.length === 0) throw new Error('This file is empty.')

  // empty columns
  const keepCol: boolean[] = Array.from({ length: columnsRead }, (_, c) => grid.some((r) => !isBlank(r.cells[c])))
  const emptyColumns = keepCol.filter((k) => !k).length
  if (emptyColumns > 0) {
    grid = grid.map((r) => ({ ...r, cells: r.cells.filter((_, c) => keepCol[c]) }))
    log.step('fix', 'Removed empty columns', emptyColumns, 'columns')
  }

  // 2. Find the header ----------------------------------------------------
  const { index: headerIndex, hasHeader } = findHeaderRow(grid.map((r) => r.cells))
  const width = grid[0].cells.length

  let headerCells: Cell[]
  let body = grid.slice(hasHeader ? headerIndex + 1 : headerIndex)

  if (hasHeader) {
    headerCells = grid[headerIndex].cells
    rowsRead -= headerIndex + 1
    log.step('fix', 'Skipped rows above the header', headerIndex, 'rows', 'Title or notes above the column names were ignored.')
  } else {
    headerCells = Array.from({ length: width }, () => null)
    log.step('info', 'No header row found', 1, 'file', 'Columns were named Column 1, Column 2, …')
  }

  const headerLower = headerCells.map((c) => normalizeText(asText(c)).toLowerCase())

  // header repeated on later pages
  if (hasHeader) {
    const before = body.length
    body = body.filter((r) => !r.cells.every((c, i) => normalizeText(asText(c)).toLowerCase() === headerLower[i]))
    log.step('fix', 'Removed repeated header rows', before - body.length, 'rows')
    rowsRead -= before - body.length
  }

  // "Total" rows
  {
    const before = body.length
    body = body.filter((r) => {
      const first = r.cells.find((c) => !isBlank(c))
      return !(typeof first === 'string' && SUMMARY_ROW.test(first.trim()))
    })
    log.step('fix', 'Removed total / summary rows', before - body.length, 'rows', 'Rows like "Total" would be counted twice in the charts.')
  }

  // footnotes at the bottom ("Source: ...", "Note: ...")
  {
    let removed = 0
    while (body.length > 0 && width >= 3) {
      const filled = body[body.length - 1].cells.filter((c) => !isBlank(c))
      if (filled.length !== 1) break
      const text = typeof filled[0] === 'string' ? filled[0].trim() : ''
      if (!(FOOTNOTE.test(text) || text.split(/\s+/).length >= 4)) break
      body.pop()
      removed += 1
    }
    log.step('fix', 'Removed note rows at the bottom', removed, 'rows')
  }

  if (body.length === 0) throw new Error('The file has column names but no data rows.')

  // 3. Names --------------------------------------------------------------
  const { names, emptyCount, duplicateCount } = buildHeaders(headerCells)
  if (hasHeader) {
    log.step('fix', 'Named unnamed columns', emptyCount, 'columns', 'Blank headers became Column 1, Column 2, …')
  }
  log.step('fix', 'Renamed duplicate column names', duplicateCount, 'columns', 'Repeated names got a number, like "Name (2)".')

  const rawPreview = {
    header: headerCells.map((c, i) => (isBlank(c) ? names[i] : asText(c))),
    rows: body.slice(0, 10).map((r) => r.cells.map((c) => asText(c))),
  }

  // 4. Cell-level tidy-up -------------------------------------------------
  let trimmed = 0
  const tokenCounts: Map<string, number>[] = names.map(() => new Map())
  let tokenTotal = 0

  const normalised = body.map((r) => ({
    source: r.source,
    cells: r.cells.map((c, col): Cell => {
      if (typeof c === 'string') {
        const t = normalizeText(c)
        if (t !== c) trimmed += 1
        if (t === '') return null
        if (isMissingToken(t)) {
          const map = tokenCounts[col]
          map.set(t, (map.get(t) ?? 0) + 1)
          tokenTotal += 1
          return null
        }
        return t
      }
      return c === undefined ? null : c
    }),
  }))

  log.step('fix', 'Trimmed extra spaces', trimmed, 'cells', 'Leading, trailing and doubled spaces were removed.')

  if (tokenTotal > 0) {
    const all = new Map<string, number>()
    for (const map of tokenCounts) for (const [k, v] of map) all.set(k, (all.get(k) ?? 0) + v)
    const parts = [...all.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} × ${v}`)
    log.step('fix', 'Turned placeholders into proper missing values', tokenTotal, 'cells', parts.length ? `Found ${list(parts, 5)}` : undefined)
  }

  // rows with nothing left
  let kept = normalised.filter((r) => !r.cells.every((c) => c === null))
  log.step('fix', 'Removed rows with no data', normalised.length - kept.length, 'rows')

  // exact duplicates
  {
    const seen = new Set<string>()
    const unique: typeof kept = []
    for (const r of kept) {
      const key = r.cells.map((c) => (c === null ? '\u0000' : String(c))).join('\u0001')
      if (seen.has(key)) continue
      seen.add(key)
      unique.push(r)
    }
    const removed = kept.length - unique.length

    if (removed > 0 && removed / kept.length > 0.5) {
      // More than half the rows being "duplicates" usually means a table of
      // repeated answers (a survey), not a copying mistake.
      log.step('info', 'Many identical rows were kept', removed, 'rows', 'More than half of the rows repeat, which is normal for survey-style data, so none were removed.')
    } else {
      log.step('fix', 'Removed duplicate rows', removed, 'rows', 'Rows that were exact copies of an earlier row.')
      kept = unique
    }
  }

  if (kept.length === 0) throw new Error('No usable data rows were found in this file.')

  // 5. Understand each column --------------------------------------------
  const source = kept.map((r) => r.source)
  const inferred: Inferred[] = names.map((name, c) =>
    inferColumn(name, kept.map((r) => r.cells[c]), source, log)
  )

  // 6. Columns with nothing in them --------------------------------------
  const finalCols: { name: string; inf: Inferred }[] = []
  let emptiedColumns = 0
  names.forEach((name, c) => {
    if (inferred[c].kind === 'Empty') emptiedColumns += 1
    else finalCols.push({ name, inf: inferred[c] })
  })
  log.step('fix', 'Removed columns with no usable values', emptiedColumns, 'columns')

  if (finalCols.length === 0) throw new Error('No usable columns were found in this file.')

  // 7. Meaning + things worth flagging -----------------------------------
  const columns: CleanedColumn[] = finalCols.map(({ name, inf }) => {
    const semantic = detectSemanticType(name, inf.kind, {
      currency: inf.currency,
      percent: inf.percent,
      unit: inf.unit,
    })
    if (inf.kind === 'Number') checkNumbers(name, semantic, inf.values, log, inf.notes)
    if (inf.kind === 'ID') {
      log.step('info', `${quoted(name)} looks like an identifier`, kept.length, 'cells', 'Identifiers are kept in the table but not charted.', name)
    }
    return {
      name,
      kind: inf.kind,
      semantic,
      notes: inf.notes,
      unit: inf.unit,
      currency: inf.currency,
      percent: inf.percent,
    }
  })

  const rows: DataRow[] = kept.map((_, r) => {
    const row: DataRow = {}
    for (const { name, inf } of finalCols) row[name] = inf.values[r]
    return row
  })

  const fixes = log.steps.filter((s) => s.kind === 'fix')

  return {
    rows,
    columns,
    report: {
      fileName,
      sheetName: table.sheetName,
      delimiter: table.delimiter,
      rowsRead,
      columnsRead,
      rowsKept: rows.length,
      columnsKept: columns.length,
      steps: log.steps,
      changes: log.changes,
      fixCount: fixes.length,
      cellsFixed: fixes.filter((s) => s.noun === 'cells').reduce((sum, s) => sum + s.count, 0),
      warningCount: log.steps.filter((s) => s.kind === 'warning').length,
      rawPreview,
    },
  }
}

export { MAX_ROWS }

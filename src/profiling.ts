// All the data-analysis logic lives here, separate from the screen (App.tsx).
// Nothing in this file knows about React.

export type DataRow = Record<string, unknown>

// ---------- Column type detection (moved from App.tsx, unchanged) ----------

// STEP 1: Basic column type detection
export function detectColumnType(values: unknown[]): string {
  const nonEmptyValues = values.filter(
    (value) => value !== null && value !== undefined && value !== ''
  )

  if (nonEmptyValues.length === 0) return 'Empty'

  const isNumeric = nonEmptyValues.every(
    (value) =>
      typeof value === 'number' ||
      (typeof value === 'string' &&
        value.trim() !== '' &&
        Number.isFinite(Number(value)))
  )

  if (isNumeric) return 'Number'

  const uniqueValues = new Set(
    nonEmptyValues.map((value) => String(value).trim().toLowerCase())
  )

  if (uniqueValues.size < nonEmptyValues.length) return 'Category'

  return 'Text'
}

// STEP 2: Semantic classification
export function detectSemanticType(
  columnName: string,
  basicType: string
): string {
  const name = columnName.toLowerCase().replace(/[_-]/g, ' ')

  if (name.includes('date') || name.includes('time')) return 'Date'

  if (
    name.includes('salary') ||
    name.includes('revenue') ||
    name.includes('price') ||
    name.includes('cost') ||
    name.includes('income')
  ) return 'Money'

  if (
    name.includes('percentage') ||
    name.includes('percent') ||
    name.includes('rate')
  ) return 'Percentage'

  if (name.includes('age')) return 'Age'

  if (name.includes('quantity') || name.includes('count')) {
    return 'Quantity'
  }

  if (
    name.includes('department') ||
    name.includes('category') ||
    name.includes('type') ||
    name.includes('status')
  ) return 'Category'

  return basicType
}

// ---------- Data profiling (Stage 4) ----------

export type NumericStats = {
  count: number
  sum: number
  average: number
  min: number
  max: number
}

export type TopValue = {
  label: string
  count: number
  percent: number
}

export type ColumnProfile = {
  name: string
  basicType: string
  semanticType: string
  filled: number
  missing: number
  unique: number
  completeness: number
  numeric: NumericStats | null
  topValues: TopValue[]
}

// One place that decides what counts as a "missing" cell
export function isMissing(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'number') return Number.isNaN(value)
  if (typeof value === 'string') return value.trim() === ''
  return false
}

export function toNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

// How often does each value appear? (case-insensitive, sorted most common first)
export function countValues(
  values: unknown[]
): { label: string; count: number }[] {
  const counts = new Map<string, { label: string; count: number }>()

  for (const value of values) {
    if (isMissing(value)) continue

    const label = String(value).trim()
    const key = label.toLowerCase()
    const entry = counts.get(key)

    if (entry) {
      entry.count += 1
    } else {
      counts.set(key, { label, count: 1 })
    }
  }

  return Array.from(counts.values()).sort((a, b) => b.count - a.count)
}

export function profileColumn(
  name: string,
  values: unknown[],
  basicType: string,
  semanticType: string
): ColumnProfile {
  const present = values.filter((value) => !isMissing(value))
  const filled = present.length
  const missing = values.length - filled
  const entries = countValues(present)

  // Numeric statistics
  let numeric: NumericStats | null = null
  if (basicType === 'Number') {
    const numbers = present
      .map(toNumber)
      .filter((n): n is number => n !== null)

    if (numbers.length > 0) {
      let sum = 0
      let min = numbers[0]
      let max = numbers[0]
      for (const n of numbers) {
        sum += n
        if (n < min) min = n
        if (n > max) max = n
      }
      numeric = {
        count: numbers.length,
        sum,
        average: sum / numbers.length,
        min,
        max,
      }
    }
  }

  // Most frequent values (for category columns only)
  const topValues: TopValue[] =
    basicType === 'Category'
      ? entries.slice(0, 5).map((entry) => ({
          label: entry.label,
          count: entry.count,
          percent: filled > 0 ? (entry.count / filled) * 100 : 0,
        }))
      : []

  return {
    name,
    basicType,
    semanticType,
    filled,
    missing,
    unique: entries.length,
    completeness: values.length > 0 ? (filled / values.length) * 100 : 0,
    numeric,
    topValues,
  }
}

export function profileDataset(rowCount: number, profiles: ColumnProfile[]) {
  const totalCells = rowCount * profiles.length
  const missingCells = profiles.reduce((sum, p) => sum + p.missing, 0)

  return {
    totalRecords: rowCount,
    totalColumns: profiles.length,
    numericColumns: profiles.filter((p) => p.basicType === 'Number').length,
    categoricalColumns: profiles.filter((p) => p.basicType === 'Category')
      .length,
    missingCells,
    completeness:
      totalCells > 0 ? ((totalCells - missingCells) / totalCells) * 100 : 0,
  }
}

// ---------- Formatting helpers ----------

export function formatNumber(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

export function completenessLevel(percent: number): string {
  if (percent >= 95) return 'good'
  if (percent >= 80) return 'warn'
  return 'bad'
}

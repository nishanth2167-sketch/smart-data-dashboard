import { useState, type ChangeEvent } from 'react'
import Papa from 'papaparse'
import * as XLSX from 'xlsx'
import './App.css'

type DataRow = Record<string, unknown>

// STEP 1: Basic column type detection
function detectColumnType(values: unknown[]): string {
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
function detectSemanticType(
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

// ---- PROFILING START (Stage 4) ----

type NumericStats = {
  count: number
  sum: number
  average: number
  min: number
  max: number
}

type TopValue = {
  label: string
  count: number
  percent: number
}

type ColumnProfile = {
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
function isMissing(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'number') return Number.isNaN(value)
  if (typeof value === 'string') return value.trim() === ''
  return false
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function profileColumn(
  name: string,
  values: unknown[],
  basicType: string,
  semanticType: string
): ColumnProfile {
  const present = values.filter((value) => !isMissing(value))
  const filled = present.length
  const missing = values.length - filled

  // Count how often each value appears (case-insensitive, trimmed)
  const counts = new Map<string, { label: string; count: number }>()
  for (const value of present) {
    const label = String(value).trim()
    const key = label.toLowerCase()
    const entry = counts.get(key)
    if (entry) {
      entry.count += 1
    } else {
      counts.set(key, { label, count: 1 })
    }
  }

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
      ? Array.from(counts.values())
          .sort((a, b) => b.count - a.count)
          .slice(0, 5)
          .map((entry) => ({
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
    unique: counts.size,
    completeness: values.length > 0 ? (filled / values.length) * 100 : 0,
    numeric,
    topValues,
  }
}

function profileDataset(rowCount: number, profiles: ColumnProfile[]) {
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

// ---- PROFILING END ----

function formatNumber(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

function completenessLevel(percent: number): string {
  if (percent >= 95) return 'good'
  if (percent >= 80) return 'warn'
  return 'bad'
}

// A small circular progress ring (pure SVG, no library needed)
function CompletenessRing({ percent }: { percent: number }) {
  const radius = 34
  const circumference = 2 * Math.PI * radius
  const offset = circumference - (percent / 100) * circumference

  return (
    <svg
      className={`ring ring-${completenessLevel(percent)}`}
      width="84"
      height="84"
      viewBox="0 0 84 84"
      role="img"
      aria-label={`Completeness ${percent.toFixed(1)} percent`}
    >
      <circle className="ring-track" cx="42" cy="42" r={radius} />
      <circle
        className="ring-value"
        cx="42"
        cy="42"
        r={radius}
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        transform="rotate(-90 42 42)"
      />
    </svg>
  )
}

function App() {
  const [fileName, setFileName] = useState('')
  const [data, setData] = useState<DataRow[]>([])
  const [error, setError] = useState('')

  const columns = data.length > 0 ? Object.keys(data[0]) : []

  // STEP 3: Analyse every column
  const columnTypes = columns.map((column) => {
    const values = data.map((row) => row[column])
    const basicType = detectColumnType(values)

    return {
      name: column,
      basicType,
      semanticType: detectSemanticType(column, basicType),
    }
  })

  // STEP 3B: Profile every column and the whole dataset (Stage 4)
  const profiles = columnTypes.map((column) =>
    profileColumn(
      column.name,
      data.map((row) => row[column.name]),
      column.basicType,
      column.semanticType
    )
  )
  const summary = profileDataset(data.length, profiles)
  const numericProfiles = profiles.filter((p) => p.numeric !== null)
  const categoryProfiles = profiles.filter((p) => p.topValues.length > 0)

  // STEP 4: Upload and read CSV / Excel files
  const handleFileChange = async (
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0]

    if (!file) return

    setFileName(file.name)
    setData([])
    setError('')

    try {
      if (file.name.toLowerCase().endsWith('.csv')) {
        Papa.parse<DataRow>(file, {
          header: true,
          skipEmptyLines: true,
          dynamicTyping: true,

          complete: (results) => {
            if (results.errors.length > 0) {
              setError('Some rows could not be read correctly.')
            }

            setData(results.data)
          },

          error: (err) => {
            setError(err.message)
          },
        })
      } else if (
        file.name.toLowerCase().endsWith('.xlsx') ||
        file.name.toLowerCase().endsWith('.xls')
      ) {
        const buffer = await file.arrayBuffer()
        const workbook = XLSX.read(buffer)
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]]

        if (!firstSheet) {
          setError('The Excel file does not contain a worksheet.')
          return
        }

        const rows = XLSX.utils.sheet_to_json<DataRow>(
          firstSheet,
          { defval: '' }
        )

        setData(rows)
      } else {
        setError('Please upload a CSV or Excel file.')
      }
    } catch {
      setError('Unable to read this file. Please try another file.')
    }
  }

  return (
    <div className="app">
      <header className="topbar">
        <h2>Data<span>Flow</span></h2>
        <p>Smart Data Dashboard</p>
      </header>

      <main className="dashboard">

        <section className="welcome">
          <div>
            <h1>Turn your data into insights.</h1>
            <p>Upload a dataset and let your data tell its story.</p>
          </div>
        </section>

        <section className="upload-section">
          <h2>Upload your dataset</h2>
          <p>Start by uploading a CSV or Excel file.</p>

          <label className="upload-box">
            <span className="upload-icon">↑</span>
            <strong>Choose a file to upload</strong>
            <span>CSV or Excel files</span>

            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={handleFileChange}
            />
          </label>

          {fileName && (
            <p className="file-name">Selected: {fileName}</p>
          )}

          {error && (
            <p className="error-message">{error}</p>
          )}
        </section>

        <section className="overview">
          <h2>Dashboard overview</h2>

          <div className="overview-grid">
            <div className="overview-card">
              <span>Total rows</span>
              <strong>{data.length || '--'}</strong>
            </div>

            <div className="overview-card">
              <span>Total columns</span>
              <strong>{columns.length || '--'}</strong>
            </div>

            <div className="overview-card">
              <span>Charts generated</span>
              <strong>--</strong>
            </div>
          </div>
        </section>

        {data.length > 0 && (
          <section className="data-preview">
            <h2>Column analysis</h2>
            <p>Understanding the type and meaning of your data.</p>

            <div className="overview-grid">
              {columnTypes.map((column) => (
                <div className="overview-card" key={column.name}>
                  <span>{column.name}</span>
                  <strong>{column.semanticType}</strong>
                  <small>Basic type: {column.basicType}</small>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ---------- Stage 4: Data profiling ---------- */}

        {data.length > 0 && (
          <section className="profile-section">
            <h2>Dataset summary</h2>
            <p className="section-subtitle">
              A quick health check of your uploaded data.
            </p>

            <div className="summary-grid">
              <div className="stat-card accent-blue">
                <span className="stat-label">Numeric columns</span>
                <strong>{summary.numericColumns}</strong>
              </div>

              <div className="stat-card accent-purple">
                <span className="stat-label">Categorical columns</span>
                <strong>{summary.categoricalColumns}</strong>
              </div>

              <div
                className={`stat-card accent-${
                  summary.missingCells === 0 ? 'green' : 'orange'
                }`}
              >
                <span className="stat-label">Missing values</span>
                <strong>{formatNumber(summary.missingCells)}</strong>
              </div>

              <div className="stat-card ring-card">
                <CompletenessRing percent={summary.completeness} />
                <div>
                  <span className="stat-label">Completeness</span>
                  <strong>{summary.completeness.toFixed(1)}%</strong>
                </div>
              </div>
            </div>
          </section>
        )}

        {numericProfiles.length > 0 && (
          <section className="profile-section">
            <h2>Numeric statistics</h2>
            <p className="section-subtitle">
              Average, range and total for every numeric column.
            </p>

            <div className="numeric-grid">
              {numericProfiles.map((profile) => {
                const stats = profile.numeric!
                const span = stats.max - stats.min
                const averagePosition =
                  span === 0
                    ? 50
                    : ((stats.average - stats.min) / span) * 100

                return (
                  <div className="numeric-card" key={profile.name}>
                    <div className="numeric-header">
                      <h3>{profile.name}</h3>
                      <span className="badge">{profile.semanticType}</span>
                    </div>

                    <div className="numeric-average">
                      <span>Average</span>
                      <strong>{formatNumber(stats.average)}</strong>
                    </div>

                    <div className="range">
                      <div className="range-track">
                        <div
                          className="range-marker"
                          style={{ left: `${averagePosition}%` }}
                        />
                      </div>
                      <div className="range-labels">
                        <span>Min {formatNumber(stats.min)}</span>
                        <span>Max {formatNumber(stats.max)}</span>
                      </div>
                    </div>

                    <div className="numeric-footer">
                      <div>
                        <span>Sum</span>
                        <strong>{formatNumber(stats.sum)}</strong>
                      </div>
                      <div>
                        <span>Count</span>
                        <strong>{formatNumber(stats.count)}</strong>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {data.length > 0 && (
          <section className="data-preview">
            <h2>Data quality</h2>
            <p className="section-subtitle">
              Filled cells, missing cells and unique values per column.
            </p>

            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>Column</th>
                    <th>Completeness</th>
                    <th>Filled</th>
                    <th>Missing</th>
                    <th>Unique</th>
                  </tr>
                </thead>

                <tbody>
                  {profiles.map((profile) => (
                    <tr key={profile.name}>
                      <td>
                        <strong>{profile.name}</strong>
                      </td>
                      <td>
                        <div className="meter">
                          <div className="meter-track">
                            <div
                              className={`meter-fill meter-${completenessLevel(
                                profile.completeness
                              )}`}
                              style={{ width: `${profile.completeness}%` }}
                            />
                          </div>
                          <span>{profile.completeness.toFixed(0)}%</span>
                        </div>
                      </td>
                      <td>{formatNumber(profile.filled)}</td>
                      <td
                        className={profile.missing > 0 ? 'cell-warn' : ''}
                      >
                        {formatNumber(profile.missing)}
                      </td>
                      <td>{formatNumber(profile.unique)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {categoryProfiles.length > 0 && (
          <section className="profile-section">
            <h2>Category breakdown</h2>
            <p className="section-subtitle">
              How often each value appears (top 5 per column).
            </p>

            <div className="numeric-grid">
              {categoryProfiles.map((profile) => (
                <div className="numeric-card" key={profile.name}>
                  <div className="numeric-header">
                    <h3>{profile.name}</h3>
                    <span className="badge">
                      {profile.unique} unique
                    </span>
                  </div>

                  <div className="freq-list">
                    {profile.topValues.map((item) => (
                      <div className="freq-row" key={item.label}>
                        <div className="freq-top">
                          <span>{item.label}</span>
                          <span>
                            {item.count} · {item.percent.toFixed(0)}%
                          </span>
                        </div>
                        <div className="freq-track">
                          <div
                            className="freq-fill"
                            style={{ width: `${item.percent}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="charts-placeholder">
          <h2>Your visualizations</h2>
          <p>Charts will appear here in a later stage.</p>
        </section>

        {data.length > 0 && (
          <section className="data-preview">
            <h2>Dataset preview</h2>
            <p>Showing the first 10 rows of your uploaded data.</p>

            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    {columns.map((column) => (
                      <th key={column}>{column}</th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {data.slice(0, 10).map((row, index) => (
                    <tr key={index}>
                      {columns.map((column) => (
                        <td key={column}>
                          {String(row[column] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

      </main>
    </div>
  )
}

export default App
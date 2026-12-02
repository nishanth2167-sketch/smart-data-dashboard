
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

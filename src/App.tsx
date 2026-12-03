import { useEffect, useState, type ChangeEvent, type DragEvent } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import Papa from 'papaparse'
import * as XLSX from 'xlsx'
import './App.css'
import { AnimatedNumber } from './components/AnimatedNumber'
import { CompletenessRing } from './components/CompletenessRing'
import { Reveal, StaggerGroup, StaggerItem } from './components/Reveal'
import {
  completenessLevel,
  detectColumnType,
  detectSemanticType,
  formatNumber,
  profileColumn,
  profileDataset,
  type DataRow,
} from './profiling'

function App() {
  const [fileName, setFileName] = useState('')
  const [data, setData] = useState<DataRow[]>([])
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [activeSection, setActiveSection] = useState('overview')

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

  // Track the section currently visible in the dashboard.
  useEffect(() => {
    const sectionIds = [
      'overview', 'upload', 'column-analysis', 'dataset-summary',
      'numeric-statistics', 'data-quality', 'category-breakdown',
      'visualizations', 'dataset-preview',
    ]
    const sections = sectionIds
      .map((id) => document.getElementById(id))
      .filter((section): section is HTMLElement => section !== null)

    if (!sections.length) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]
        if (visible) setActiveSection(visible.target.id)
      },
      { rootMargin: '-110px 0px -62% 0px', threshold: [0, 0.15, 0.35, 0.6] }
    )

    sections.forEach((section) => observer.observe(section))
    return () => observer.disconnect()
  }, [data.length, numericProfiles.length, categoryProfiles.length])

  const navigateTo = (sectionId: string) => {
    const section = document.getElementById(sectionId)
    if (!section) return
    section.scrollIntoView({ behavior: 'smooth', block: 'start' })
    setActiveSection(sectionId)
    setMobileNavOpen(false)
  }

  const navigationItems = [
    { id: 'overview', label: 'Overview', icon: '⌂', available: true },
    { id: 'upload', label: 'Upload dataset', icon: '↑', available: true },
    { id: 'column-analysis', label: 'Column analysis', icon: '▦', available: data.length > 0 },
    { id: 'dataset-summary', label: 'Dataset summary', icon: '◉', available: data.length > 0 },
    { id: 'numeric-statistics', label: 'Numeric statistics', icon: '∑', available: numericProfiles.length > 0 },
    { id: 'data-quality', label: 'Data quality', icon: '✓', available: data.length > 0 },
    { id: 'category-breakdown', label: 'Category breakdown', icon: '▤', available: categoryProfiles.length > 0 },
    { id: 'visualizations', label: 'Visualizations', icon: '▥', available: true },
    { id: 'dataset-preview', label: 'Dataset preview', icon: '▧', available: data.length > 0 },
  ]

  // STEP 4: Read a CSV / Excel file (used by both the file picker and drag-and-drop)
  const processFile = async (file: File) => {
    setFileName(file.name)
    setData([])
    setError('')
    setIsLoading(true)

    try {
      const lowerName = file.name.toLowerCase()

      if (lowerName.endsWith('.csv')) {
        Papa.parse<DataRow>(file, {
          header: true,
          skipEmptyLines: true,
          dynamicTyping: true,

          complete: (results) => {
            if (results.errors.length > 0) {
              setError('Some rows could not be read correctly.')
            }

            setData(results.data)
            setIsLoading(false)
          },

          error: (err) => {
            setError(err.message)
            setIsLoading(false)
          },
        })
      } else if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
        const buffer = await file.arrayBuffer()
        const workbook = XLSX.read(buffer)
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]]

        if (!firstSheet) {
          setError('The Excel file does not contain a worksheet.')
          setIsLoading(false)
          return
        }

        const rows = XLSX.utils.sheet_to_json<DataRow>(firstSheet, {
          defval: '',
        })

        setData(rows)
        setIsLoading(false)
      } else {
        setError('Please upload a CSV or Excel file.')
        setIsLoading(false)
      }
    } catch {
      setError('Unable to read this file. Please try another file.')
      setIsLoading(false)
    }
  }

  // Upload with the file picker
  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]

    if (!file) return

    void processFile(file)

    // Lets the user pick the same file again later
    event.target.value = ''
  }

  // Upload with drag-and-drop
  const handleDragOver = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = (event: DragEvent<HTMLLabelElement>) => {
    // Ignore "leaving" caused by moving over a child element
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return
    }
    setIsDragging(false)
  }

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault()
    setIsDragging(false)

    const file = event.dataTransfer.files?.[0]
    if (file) void processFile(file)
  }

  const uploadState = isLoading
    ? 'loading'
    : isDragging
      ? 'dragging'
      : 'idle'

  return (
    // reducedMotion="user": people who turned on "reduce motion" in their
    // system settings get gentler animations automatically.
    <MotionConfig reducedMotion="user">
      <div className="app">
        <motion.header
          className="topbar"
          initial={{ opacity: 0, y: -16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
        >
          <h2>Data<span>Flow</span></h2>
          <p>Smart Data Dashboard</p>
        </motion.header>

        <div className={`dashboard-layout${sidebarCollapsed ? ' sidebar-collapsed' : ''}${mobileNavOpen ? ' mobile-nav-open' : ''}`}>
          <button
            className="mobile-nav-toggle"
            type="button"
            aria-label={mobileNavOpen ? 'Close navigation' : 'Open navigation'}
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen((open) => !open)}
          >
            <span>{mobileNavOpen ? '×' : '☰'}</span>
            <span>Menu</span>
          </button>

          <aside className="sidebar" aria-label="Dashboard navigation">
            <div className="sidebar-heading">
              <span className="sidebar-eyebrow">WORKSPACE</span>
              <button
                className="sidebar-collapse"
                type="button"
                aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
              >
                {sidebarCollapsed ? '»' : '«'}
              </button>
            </div>
            <nav className="sidebar-nav">
              {navigationItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-link${activeSection === item.id ? ' active' : ''}`}
                  onClick={() => navigateTo(item.id)}
                  disabled={!item.available}
                  title={sidebarCollapsed ? item.label : undefined}
                  aria-current={activeSection === item.id ? 'location' : undefined}
                >
                  <span className="nav-icon" aria-hidden="true">{item.icon}</span>
                  <span className="nav-label">{item.label}</span>
                  {activeSection === item.id && <span className="nav-indicator" />}
                </button>
              ))}
            </nav>
            <div className="sidebar-footer">
              <span className="sidebar-status-dot" />
              <span className="nav-label">{data.length > 0 ? 'Dataset loaded' : 'Ready for a dataset'}</span>
            </div>
          </aside>

          <main className="dashboard">
          <Reveal className="welcome" id="overview">
            <div>
              <h1>Turn your data into insights.</h1>
              <p>Upload a dataset and let your data tell its story.</p>
            </div>
          </Reveal>

          <Reveal className="upload-section" id="upload">
            <h2>Upload your dataset</h2>
            <p>Start by uploading a CSV or Excel file, or drag it onto the box.</p>

            <motion.label
              className={`upload-box${isDragging ? ' dragging' : ''}`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              animate={{ scale: isDragging ? 1.02 : 1 }}
              whileTap={{ scale: 0.99 }}
              transition={{ type: 'spring', stiffness: 300, damping: 24 }}
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={uploadState}
                  className="upload-content"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.18 }}
                >
                  {uploadState === 'loading' && (
                    <>
                      <div className="spinner" />
                      <strong>Reading your file…</strong>
                      <span>This only takes a moment</span>
                    </>
                  )}

                  {uploadState === 'dragging' && (
                    <>
                      <span className="upload-icon">⇩</span>
                      <strong>Drop it here</strong>
                      <span>Release to upload</span>
                    </>
                  )}

                  {uploadState === 'idle' && (
                    <>
                      <span className="upload-icon">↑</span>
                      <strong>Choose a file or drag it here</strong>
                      <span>CSV or Excel files</span>
                    </>
                  )}
                </motion.div>
              </AnimatePresence>

              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={handleFileChange}
              />
            </motion.label>

            <AnimatePresence mode="wait">
              {data.length > 0 && !isLoading ? (
                <motion.div
                  key="success"
                  className="success-chip"
                  initial={{ opacity: 0, y: 8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0 }}
                >
                  <span className="success-icon">✓</span>
                  {fileName} · {data.length} rows × {columns.length} columns
                </motion.div>
              ) : fileName && !isLoading ? (
                <motion.p
                  key="selected"
                  className="file-name"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                >
                  Selected: {fileName}
                </motion.p>
              ) : null}
            </AnimatePresence>

            {error && (
              <motion.p
                className="error-message"
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
              >
                {error}
              </motion.p>
            )}
          </Reveal>

          <Reveal className="overview" id="dashboard-overview">
            <h2>Dashboard overview</h2>

            <StaggerGroup className="overview-grid">
              <StaggerItem className="overview-card">
                <span>Total rows</span>
                <strong>
                  {data.length ? <AnimatedNumber value={data.length} /> : '--'}
                </strong>
              </StaggerItem>

              <StaggerItem className="overview-card">
                <span>Total columns</span>
                <strong>
                  {columns.length ? (
                    <AnimatedNumber value={columns.length} />
                  ) : (
                    '--'
                  )}
                </strong>
              </StaggerItem>

              <StaggerItem className="overview-card">
                <span>Charts generated</span>
                <strong>--</strong>
              </StaggerItem>
            </StaggerGroup>
          </Reveal>

          {data.length === 0 && !isLoading && (
            <Reveal className="empty-state">
              <h2>How DataFlow works</h2>
              <p className="section-subtitle">
                Three steps from a raw file to a clear picture.
              </p>

              <StaggerGroup className="steps-grid">
                <StaggerItem className="step-card">
                  <span className="step-number">1</span>
                  <h3>Upload</h3>
                  <p>Drop in a CSV or Excel file. It is read in your browser.</p>
                </StaggerItem>

                <StaggerItem className="step-card">
                  <span className="step-number">2</span>
                  <h3>Understand</h3>
                  <p>DataFlow detects column types and checks data quality.</p>
                </StaggerItem>

                <StaggerItem className="step-card">
                  <span className="step-number">3</span>
                  <h3>Explore</h3>
                  <p>See statistics and interactive charts straight away.</p>
                </StaggerItem>
              </StaggerGroup>
            </Reveal>
          )}

          {data.length > 0 && (
            <Reveal className="data-preview">
              <h2>Column analysis</h2>
              <p>Understanding the type and meaning of your data.</p>

              <StaggerGroup className="overview-grid">
                {columnTypes.map((column) => (
                  <StaggerItem className="overview-card" key={column.name}>
                    <span>{column.name}</span>
                    <strong>{column.semanticType}</strong>
                    <small>Basic type: {column.basicType}</small>
                  </StaggerItem>
                ))}
              </StaggerGroup>
            </Reveal>
          )}

          {/* ---------- Stage 4: Data profiling ---------- */}

          {data.length > 0 && (
            <Reveal className="profile-section">
              <h2>Dataset summary</h2>
              <p className="section-subtitle">
                A quick health check of your uploaded data.
              </p>

              <StaggerGroup className="summary-grid">
                <StaggerItem className="stat-card accent-blue">
                  <span className="stat-label">Numeric columns</span>
                  <strong>
                    <AnimatedNumber value={summary.numericColumns} />
                  </strong>
                </StaggerItem>

                <StaggerItem className="stat-card accent-purple">
                  <span className="stat-label">Categorical columns</span>
                  <strong>
                    <AnimatedNumber value={summary.categoricalColumns} />
                  </strong>
                </StaggerItem>

                <StaggerItem
                  className={`stat-card accent-${
                    summary.missingCells === 0 ? 'green' : 'orange'
                  }`}
                >
                  <span className="stat-label">Missing values</span>
                  <strong>
                    <AnimatedNumber value={summary.missingCells} />
                  </strong>
                </StaggerItem>

                <StaggerItem className="stat-card ring-card">
                  <CompletenessRing percent={summary.completeness} />
                  <div>
                    <span className="stat-label">Completeness</span>
                    <strong>
                      <AnimatedNumber
                        value={summary.completeness}
                        decimals={1}
                        suffix="%"
                      />
                    </strong>
                  </div>
                </StaggerItem>
              </StaggerGroup>
            </Reveal>
          )}

          {/* ---------- end Dataset summary ---------- */}

          {numericProfiles.length > 0 && (
            <Reveal className="profile-section">
              <h2>Numeric statistics</h2>
              <p className="section-subtitle">
                Average, range and total for every numeric column.
              </p>

              <StaggerGroup className="numeric-grid">
                {numericProfiles.map((profile) => {
                  const stats = profile.numeric!
                  const span = stats.max - stats.min
                  const averagePosition =
                    span === 0
                      ? 50
                      : ((stats.average - stats.min) / span) * 100

                  return (
                    <StaggerItem className="numeric-card" key={profile.name}>
                      <div className="numeric-header">
                        <h3>{profile.name}</h3>
                        <span className="badge">{profile.semanticType}</span>
                      </div>

                      <div className="numeric-average">
                        <span>Average</span>
                        <strong>
                          <AnimatedNumber value={stats.average} />
                        </strong>
                      </div>

                      <div className="range">
                        <div className="range-track">
                          <motion.div
                            className="range-marker"
                            initial={{ left: '0%' }}
                            whileInView={{ left: `${averagePosition}%` }}
                            viewport={{ once: true }}
                            transition={{
                              duration: 0.9,
                              delay: 0.3,
                              ease: 'easeOut',
                            }}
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
                    </StaggerItem>
                  )
                })}
              </StaggerGroup>
            </Reveal>
          )}

          {data.length > 0 && (
            <Reveal className="data-preview">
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
                              <motion.div
                                className={`meter-fill meter-${completenessLevel(
                                  profile.completeness
                                )}`}
                                initial={{ width: 0 }}
                                whileInView={{
                                  width: `${profile.completeness}%`,
                                }}
                                viewport={{ once: true }}
                                transition={{ duration: 0.8, ease: 'easeOut' }}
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
            </Reveal>
          )}

          {categoryProfiles.length > 0 && (
            <Reveal className="profile-section">
              <h2>Category breakdown</h2>
              <p className="section-subtitle">
                How often each value appears (top 5 per column).
              </p>

              <StaggerGroup className="numeric-grid">
                {categoryProfiles.map((profile) => (
                  <StaggerItem className="numeric-card" key={profile.name}>
                    <div className="numeric-header">
                      <h3>{profile.name}</h3>
                      <span className="badge">{profile.unique} unique</span>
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
                            <motion.div
                              className="freq-fill"
                              initial={{ width: 0 }}
                              whileInView={{ width: `${item.percent}%` }}
                              viewport={{ once: true }}
                              transition={{ duration: 0.8, ease: 'easeOut' }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </StaggerItem>
                ))}
              </StaggerGroup>
            </Reveal>
          )}

          <Reveal className="charts-placeholder" id="visualizations">
            <h2>Your visualizations</h2>
            <p>Charts will appear here in a later stage.</p>
          </Reveal>

          {data.length > 0 && (
            <Reveal className="data-preview">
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
                          <td key={column}>{String(row[column] ?? '')}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Reveal>
          )}

        
          </main>
        </div>
      </div>
    </MotionConfig>
  )
}

export default App


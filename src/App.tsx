import { useCallback, useMemo, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import './App.css'
import { EmptyState } from './components/EmptyState'
import { Sidebar } from './components/Sidebar'
import { TopFilters, type Period } from './components/TopFilters'
import { DropOverlay, UploadButton, WelcomeScreen } from './components/Upload'
import { analyseDataset, type DashboardModel } from './analysis'
import { cleanTable, type CleanedDataset } from './data/cleaning'
import { presetRange } from './data/periods'
import { planDashboard, type Search } from './data/planner'
import { readFile } from './data/reader'
import { PAGES, type PageId } from './navigation'
import { ColumnAnalysisPage } from './pages/ColumnAnalysisPage'
import { DashboardPage } from './pages/DashboardPage'
import { DataCleaningPage } from './pages/DataCleaningPage'
import { DataQualityPage } from './pages/DataQualityPage'
import { StatisticsPage } from './pages/StatisticsPage'

// A smooth "ease-out" curve used when a new page appears
const pageEase = [0.22, 1, 0.36, 1] as const

// Smoothly scroll back to the top (instantly if the user prefers less motion)
function scrollToTop() {
  const reduceMotion = window.matchMedia?.(
    '(prefers-reduced-motion: reduce)'
  ).matches

  window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' })
}

function App() {
  // ---- The uploaded dataset lives HERE, above the pages, so it is never
  // ---- reset when you switch pages.
  const [fileName, setFileName] = useState('')
  const [dataset, setDataset] = useState<CleanedDataset | null>(null)
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [uploadCount, setUploadCount] = useState(0) // makes pages start fresh for a new file
  const busy = useRef(false)

  // ---- Navigation state
  const [activePage, setActivePage] = useState<PageId>('dashboard')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  // Column detection + profiling. Only re-runs when the data changes
  // (not every time you click a tab), so big files stay smooth.
  const data = useMemo(() => dataset?.rows ?? [], [dataset])
  const analysis = useMemo(() => analyseDataset(data), [data])
  // Which charts to draw: worked out once per file.
  const plan = useMemo(() => (dataset ? planDashboard(dataset) : null), [dataset])
  // Top-bar filters. They are reset when a new file arrives (see processFile).
  const [period, setPeriod] = useState<Period>({ preset: 'all' })
  const [search, setSearch] = useState<Search>({ text: '' })
  // First and last day in the data: the anchor for presets and the limits of the custom dates.
  const bounds = useMemo(() => {
    let min = '', max = ''
    if (dataset && plan?.timeline) {
      for (const row of dataset.rows) {
        const v = row[plan.timeline]
        if (typeof v !== 'string') continue
        const d = v.slice(0, 10)
        if (!min || d < min) min = d
        if (!max || d > max) max = d
      }
    }
    return { min, max }
  }, [dataset, plan])
  const range = period.preset === 'all' ? {} : period.preset === 'custom' ? period : presetRange(period.preset, bounds.max, period.year)
  const model: DashboardModel = { data, fileName, ...analysis }

  const hasData = data.length > 0

  // Which pages can be opened right now
  const availability: Record<PageId, boolean> = {
    dashboard: hasData,
    'data-cleaning': hasData,
    columns: hasData,
    'data-quality': hasData,
    statistics: analysis.numericProfiles.length > 0 || analysis.categoryProfiles.length > 0,
  }

  const navigateTo = (page: PageId) => {
    setMobileNavOpen(false)
    if (page !== activePage) setActivePage(page)
    scrollToTop()
  }

  // The one way in for a file, from the button or a drop: read it (CSV, TSV, TXT or Excel),
  // then clean it (find the header, drop junk rows, fix numbers and dates).
  // If it fails, the dataset already on screen is kept.
  const processFile = useCallback(async (file: File) => {
    if (busy.current) return // one file at a time
    busy.current = true
    setError('')
    setIsLoading(true)
    try {
      const table = await readFile(file)
      await new Promise((resolve) => setTimeout(resolve, 30)) // let the spinner appear first
      setDataset(cleanTable(table, file.name))
      setFileName(file.name)
      setUploadCount((n) => n + 1)
      setPeriod({ preset: 'all' })
      setSearch({ text: '' })
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Please try another file.'
      setError(`Could not load ${file.name}. ${reason}`)
    } finally {
      busy.current = false
      setIsLoading(false)
    }
  }, [])

  // Message shown if someone lands on a page that has nothing to show
  const lockedMessage = (page: PageId): string => {
    if (!hasData) return 'Upload a dataset to see this page.'
    if (page === 'statistics') return 'This dataset has no numeric or category columns.'
    return 'This page is not available for the current dataset.'
  }

  const renderPage = () => {
    if (!availability[activePage]) {
      const label = PAGES.find((page) => page.id === activePage)?.label ?? 'This page'

      return (
        <EmptyState
          title={`${label} is not ready yet`}
          message={lockedMessage(activePage)}
          actionLabel="Go to Dashboard"
          onAction={() => navigateTo('dashboard')}
        />
      )
    }

    switch (activePage) {
      case 'dashboard':
        return dataset && plan ? <DashboardPage model={model} dataset={dataset} plan={plan} period={range} search={search} /> : null
      case 'data-cleaning':
        return dataset ? <DataCleaningPage dataset={dataset} /> : null
      case 'columns':
        return <ColumnAnalysisPage model={model} />
      case 'data-quality':
        return <DataQualityPage model={model} />
      case 'statistics':
        return <StatisticsPage model={model} />
    }
  }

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
          <h2>Dataflow</h2>
          <div className="topbar-actions">
            {hasData && activePage === 'dashboard' && (
              <TopFilters
                dataset={dataset!}
                hasDates={!!bounds.max}
                period={period}
                onPeriod={setPeriod}
                search={search}
                onSearch={setSearch}
                min={bounds.min}
                max={bounds.max}
              />
            )}
            <UploadButton onFile={processFile} isLoading={isLoading} />
          </div>
        </motion.header>

        <div
          className={`dashboard-layout${sidebarCollapsed ? ' sidebar-collapsed' : ''}${mobileNavOpen ? ' mobile-nav-open' : ''}`}
        >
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

          {/* The sidebar sits outside the page area, so it never changes
              when you switch pages. */}
          <Sidebar
            pages={PAGES}
            activePage={activePage}
            availability={availability}
            hasData={hasData}
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((collapsed) => !collapsed)}
            onNavigate={navigateTo}
          />

          <main className="dashboard">
            {error && (
              <div className="error-message upload-error" role="alert">
                <span>{error}</span>
                <button type="button" aria-label="Dismiss" onClick={() => setError('')}>×</button>
              </div>
            )}

            {/* mode="wait": the old page fades out first, then the new one
                fades in and rises slightly. */}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`${activePage}-${uploadCount}`}
                className="page"
                initial={{ opacity: 0, y: 14 }}
                animate={{
                  opacity: 1,
                  y: 0,
                  transition: { duration: 0.32, ease: pageEase },
                }}
                exit={{
                  opacity: 0,
                  y: -8,
                  transition: { duration: 0.18, ease: 'easeIn' },
                }}
              >
                {hasData ? renderPage() : <WelcomeScreen onFile={processFile} isLoading={isLoading} />}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>

        <DropOverlay onFile={processFile} />
      </div>
    </MotionConfig>
  )
}

export default App

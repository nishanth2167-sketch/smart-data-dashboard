import { useMemo, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import './App.css'
import { EmptyState } from './components/EmptyState'
import { Sidebar } from './components/Sidebar'
import { analyseDataset, type DashboardModel } from './analysis'
import { cleanTable, type CleanedDataset } from './data/cleaning'
import { planDashboard } from './data/planner'
import { readFile } from './data/reader'
import { PAGES, type PageId } from './navigation'
import { CategoryBreakdownPage } from './pages/CategoryBreakdownPage'
import { ColumnAnalysisPage } from './pages/ColumnAnalysisPage'
import { DataQualityPage } from './pages/DataQualityPage'
import { DatasetPreviewPage } from './pages/DatasetPreviewPage'
import { DatasetSummaryPage } from './pages/DatasetSummaryPage'
import { NumericStatisticsPage } from './pages/NumericStatisticsPage'
import { OverviewPage } from './pages/OverviewPage'
import { UploadPage } from './pages/UploadPage'
import { VisualizationsPage } from './pages/VisualizationsPage'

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

  // ---- Navigation state
  const [activePage, setActivePage] = useState<PageId>('overview')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  // Column detection + profiling. Only re-runs when the data changes
  // (not every time you click a tab), so big files stay smooth.
  const data = useMemo(() => dataset?.rows ?? [], [dataset])
  const analysis = useMemo(() => analyseDataset(data), [data])
  // Which charts to draw: worked out once per file.
  const plan = useMemo(() => (dataset ? planDashboard(dataset) : null), [dataset])
  const model: DashboardModel = { data, fileName, ...analysis }

  const hasData = data.length > 0

  // Which pages can be opened right now
  const availability: Record<PageId, boolean> = {
    overview: true,
    upload: true,
    'column-analysis': hasData,
    'dataset-summary': hasData,
    'numeric-statistics': analysis.numericProfiles.length > 0,
    'data-quality': hasData,
    'category-breakdown': analysis.categoryProfiles.length > 0,
    visualizations: hasData,
    'dataset-preview': hasData,
  }

  const navigateTo = (page: PageId) => {
    setMobileNavOpen(false)
    if (page !== activePage) setActivePage(page)
    scrollToTop()
  }

  // Read the file (CSV, TSV, TXT or Excel), then clean it: find the header, drop junk rows,
  // fix numbers and dates.
  const processFile = async (file: File) => {
    setFileName(file.name)
    setDataset(null)
    setError('')
    setIsLoading(true)
    try {
      setDataset(cleanTable(await readFile(file), file.name))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read this file. Please try another file.')
    } finally {
      setIsLoading(false)
    }
  }

  // Message shown if someone lands on a page that has nothing to show
  const lockedMessage = (page: PageId): string => {
    if (!hasData) return 'Upload a dataset to see this page.'
    if (page === 'numeric-statistics') return 'This dataset has no numeric columns.'
    if (page === 'category-breakdown') return 'This dataset has no category columns.'
    return 'This page is not available for the current dataset.'
  }

  const renderPage = () => {
    if (!availability[activePage]) {
      const label = PAGES.find((page) => page.id === activePage)?.label ?? 'This page'

      return (
        <EmptyState
          title={`${label} is not ready yet`}
          message={lockedMessage(activePage)}
          actionLabel="Go to Upload"
          onAction={() => navigateTo('upload')}
        />
      )
    }

    switch (activePage) {
      case 'overview':
        return (
          <OverviewPage
            model={model}
            isLoading={isLoading}
            availability={availability}
            onNavigate={navigateTo}
          />
        )
      case 'upload':
        return (
          <UploadPage
            fileName={fileName}
            rowCount={data.length}
            columnCount={analysis.columns.length}
            isLoading={isLoading}
            error={error}
            onFile={(file) => void processFile(file)}
            onNavigate={navigateTo}
          />
        )
      case 'column-analysis':
        return <ColumnAnalysisPage model={model} />
      case 'dataset-summary':
        return <DatasetSummaryPage model={model} />
      case 'numeric-statistics':
        return <NumericStatisticsPage model={model} />
      case 'data-quality':
        return <DataQualityPage model={model} />
      case 'category-breakdown':
        return <CategoryBreakdownPage model={model} />
      case 'visualizations':
        return dataset && plan ? <VisualizationsPage dataset={dataset} plan={plan} /> : null
      case 'dataset-preview':
        return <DatasetPreviewPage model={model} />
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
          <h2>Data<span>Flow</span></h2>
          <p>Smart Data Dashboard</p>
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
            {/* mode="wait": the old page fades out first, then the new one
                fades in and rises slightly. */}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activePage}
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
                {renderPage()}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      </div>
    </MotionConfig>
  )
}

export default App

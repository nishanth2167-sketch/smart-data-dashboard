// The main page: how far to trust the file, headline numbers, then the charts.

import { useMemo, useState } from 'react'
import { AutoCharts, type Chips } from '../components/AutoCharts'
import { DataHealthPanel } from '../components/DataHealthPanel'
import type { DashboardModel } from '../analysis'
import type { CleanedDataset } from '../data/cleaning'
import { monthLabel } from '../data/periods'
import { SearchBox } from '../components/TopFilters'
import { changeTone, formatValue, refreshKpis, type Search, type DashboardPlan, type Kpi } from '../data/planner'

// One headline number, with a pill for the change against the previous whole period.
function KpiCard({ kpi }: { kpi: Kpi }) {
  const change = kpi.change
  return (
    <article className="kpi-card">
      <span className="kpi-label">{kpi.label}</span>
      <div className="kpi-box">
        <div className="kpi-main">
          <strong className="kpi-value">
            {kpi.id === 'kpi-rows' ? kpi.value.toLocaleString('en-US') : formatValue(kpi.value, kpi.format, kpi.currency)}
          </strong>
          {change !== undefined && (
            <span className={`kpi-badge ${changeTone(kpi)}`}>
              {change !== 0 && <span aria-hidden="true">{change > 0 ? '▲ ' : '▼ '}</span>}
              {change > 0 ? '+' : change < 0 ? '−' : ''}{Math.abs(change)}%
            </span>
          )}
        </div>
        <div className="kpi-foot">
          {/* "Oct 2026 vs Sep 2026": never a bare percentage */}
          {change !== undefined && <span className="kpi-note">{kpi.changeLabel}</span>}
          {kpi.detail && <span className="kpi-note">{kpi.detail}</span>}
        </div>
      </div>
    </article>
  )
}

type DashboardPageProps = {
  model: DashboardModel
  dataset: CleanedDataset
  plan: DashboardPlan
  period: { from?: string; to?: string }
  fyStart?: number // only so the charts regroup when the financial year moves
  search: Search
  onSearch?: (search: Search) => void
  dates: { min: string; max: string } // first and last day in the file, empty without dates
  onClearFilters: () => void // the top-bar search and period
}

export function DashboardPage({ model, dataset, plan, period, fyStart, search, onSearch = () => {}, dates, onClearFilters }: DashboardPageProps) {
  const [chips, setChips] = useState<Chips>({})
  const [healthOpen, setHealthOpen] = useState(false)
  // One filter (top-bar period and search, plus the chips) for the cards and the charts.
  const filter = useMemo(
    () => ({ ...chips, search, date: plan.timeline, from: period.from, to: period.to }),
    [chips, search, plan.timeline, period.from, period.to, fyStart] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const kpis = useMemo(() => refreshKpis(plan.kpis, dataset.rows, filter), [dataset, plan, filter])

  const { warningCount } = dataset.report
  const span = dates.min ? `${monthLabel(dates.min)} – ${monthLabel(dates.max)}` : ''
  // Never round a file with gaps up to 100%.
  const complete = Math.floor(model.summary.completeness * 10) / 10
  const clearAll = () => {
    setChips({})
    onClearFilters()
  }

  return (
    <>
      <header className="dash-header">
        <h1 className="sr-only">Dashboard</h1>
        <div>
          <p>
            {dataset.rows.length.toLocaleString('en-US')} rows{span && ` · ${span}`} ·{' '}
            <button type="button" className="link-button" aria-haspopup="dialog" onClick={() => setHealthOpen(true)}>
              <span className={`dot${complete < 90 ? ' warn' : ''}`} aria-hidden="true" />
              {complete}% complete <span aria-hidden="true">›</span>
            </button>
          </p>
          {warningCount > 0 && (
            <p className="header-warning">
              {warningCount} data {warningCount === 1 ? 'warning' : 'warnings'} ·{' '}
              <button type="button" className="link-button" aria-haspopup="dialog" onClick={() => setHealthOpen(true)}>Review warnings</button>
            </p>
          )}
        </div>
        <SearchBox dataset={dataset} search={search} onSearch={onSearch} />
      </header>

      <AutoCharts dataset={dataset} plan={plan} filter={filter} onChips={setChips} onClear={clearAll}>
        <div className="kpi-grid">
          {kpis.map((kpi) => <KpiCard key={kpi.id} kpi={kpi} />)}
        </div>
      </AutoCharts>

      {healthOpen && <DataHealthPanel model={model} dataset={dataset} onClose={() => setHealthOpen(false)} />}
    </>
  )
}

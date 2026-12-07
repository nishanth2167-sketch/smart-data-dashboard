// The main page: headline numbers, then every chart the planner chose, then a data health card.

import { useMemo } from 'react'
import { AnimatedNumber } from '../components/AnimatedNumber'
import { AutoCharts } from '../components/AutoCharts'
import { CompletenessRing } from '../components/CompletenessRing'
import type { DashboardModel } from '../analysis'
import type { CleanedDataset } from '../data/cleaning'
import { filterRows, formatValue, refreshKpis, type Search, type DashboardPlan, type Kpi } from '../data/planner'

// One headline number, with a badge for the change against the previous whole period.
function KpiCard({ kpi }: { kpi: Kpi }) {
  const change = kpi.change
  // Green for up, red for down, grey for no change (or none worked out).
  const trend = change === undefined || change === 0 ? 'flat' : change > 0 ? 'up' : 'down'
  return (
    <article className="kpi-card">
      <span className="kpi-label">{kpi.label}</span>
      <strong className="kpi-value">
        {kpi.id === 'kpi-rows' ? kpi.value.toLocaleString('en-US') : formatValue(kpi.value, kpi.format, kpi.currency)}
      </strong>
      <div className="kpi-foot">
        {change !== undefined && (
          <span className={`kpi-badge ${trend}`}>
            {trend === 'up' ? '+' : trend === 'down' ? '−' : ''}{Math.abs(change)}%
          </span>
        )}
        <span className="kpi-note">{[kpi.changeLabel, kpi.detail].filter(Boolean).join(' · ')}</span>
      </div>
    </article>
  )
}

// What the cleaner did and how complete the data is.
function HealthCard({ dataset, completeness }: { dataset: CleanedDataset; completeness: number }) {
  const { report } = dataset
  const removed = report.rowsRead - report.rowsKept
  const warnings = report.steps.filter((s) => s.kind === 'warning').slice(0, 3)
  const stats: [string, number][] = [
    ['Rows kept', report.rowsKept],
    ['Rows removed', removed],
    ['Cells fixed', report.cellsFixed],
    ['Warnings', report.warningCount],
  ]

  return (
    <section className="health-card" aria-label="Data health">
      <h2>Data health</h2>
      <div className="health-body">
        <div className="health-ring">
          <CompletenessRing percent={completeness} />
          <div>
            <span className="kpi-label">Completeness</span>
            <strong className="kpi-value">
              <AnimatedNumber value={completeness} decimals={1} suffix="%" />
            </strong>
          </div>
        </div>

        <dl className="health-stats">
          {stats.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value.toLocaleString('en-US')}</dd>
            </div>
          ))}
        </dl>
      </div>

      {warnings.length > 0 && (
        <ul className="health-warnings">
          {warnings.map((s) => (
            <li key={s.title}>
              {s.title} ({s.count.toLocaleString('en-US')} {s.noun})
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

type DashboardPageProps = {
  model: DashboardModel
  dataset: CleanedDataset
  plan: DashboardPlan
  period: { from?: string; to?: string }
  search: Search
}

export function DashboardPage({ model, dataset, plan, period, search }: DashboardPageProps) {
  // The cards follow the period and search from the top bar. (Region chips only affect the charts.)
  const kpis = useMemo(() => {
    const rows = filterRows(dataset.rows, { date: plan.timeline, from: period.from, to: period.to, search })
    return rows === dataset.rows ? plan.kpis : refreshKpis(plan.kpis, rows, plan.timeline)
  }, [dataset, plan, period.from, period.to, search])

  return (
    <>
      <header className="page-header">
        <h1>Dashboard</h1>
        <p>
          <strong>{model.fileName}</strong> · <span>{dataset.rows.length.toLocaleString('en-US')} rows × {dataset.columns.length} columns</span>
        </p>
      </header>

      <div className="kpi-grid">
        {kpis.map((kpi) => <KpiCard key={kpi.id} kpi={kpi} />)}
      </div>

      <AutoCharts dataset={dataset} plan={plan} period={period} search={search} />

      <HealthCard dataset={dataset} completeness={model.summary.completeness} />
    </>
  )
}

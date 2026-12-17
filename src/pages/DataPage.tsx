// The file itself: its cleaned rows, what each column is, and the statistics.

import { useState, type KeyboardEvent } from 'react'
import type { DashboardModel } from '../analysis'
import { PageHeader } from '../components/PageHeader'
import { PreviewTable } from '../components/PreviewTable'
import { StaggerGroup, StaggerItem } from '../components/Reveal'
import type { CleanedDataset } from '../data/cleaning'
import { CategoryBreakdownPage } from './CategoryBreakdownPage'
import { NumericStatisticsPage } from './NumericStatisticsPage'

const TABS = ['Preview', 'Columns', 'Statistics'] as const
const PREVIEW_ROWS = 50

export function DataPage({ model, dataset }: { model: DashboardModel; dataset: CleanedDataset }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Preview')
  const names = dataset.columns.map((c) => c.name)
  const shown = Math.min(PREVIEW_ROWS, dataset.rows.length)

  // Left and right arrows move between tabs.
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length]
    setTab(next)
    document.getElementById(`tab-${next}`)?.focus()
  }

  return (
    <>
      <PageHeader title="Data" subtitle="The cleaned rows, what each column holds, and its statistics." />

      <div className="pill-tabs data-tabs" role="tablist" aria-label="Data views" onKeyDown={onKey}>
        {TABS.map((t) => (
          <button
            key={t}
            id={`tab-${t}`}
            type="button"
            role="tab"
            aria-selected={tab === t}
            aria-controls="data-panel"
            tabIndex={tab === t ? 0 : -1}
            className={`pill${tab === t ? ' active' : ''}`}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>

      <div id="data-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'Preview' && (
          <PreviewTable
            title={`First ${shown.toLocaleString('en-US')} of ${dataset.rows.length.toLocaleString('en-US')} rows`}
            header={names}
            rows={dataset.rows.slice(0, PREVIEW_ROWS).map((row) => names.map((n) => String(row[n] ?? '')))}
          />
        )}

        {tab === 'Columns' && (
          <StaggerGroup className="overview-grid">
            {model.columnTypes.map((column) => (
              <StaggerItem className="overview-card" key={column.name}>
                <span>{column.name}</span>
                <strong>{column.semanticType}</strong>
                <small>Basic type: {column.basicType}</small>
              </StaggerItem>
            ))}
          </StaggerGroup>
        )}

        {tab === 'Statistics' && (
          <>
            {model.numericProfiles.length > 0 && <NumericStatisticsPage model={model} />}
            {model.categoryProfiles.length > 0 && <CategoryBreakdownPage model={model} />}
            {model.numericProfiles.length === 0 && model.categoryProfiles.length === 0 && (
              <p>This file has no numeric or category columns to summarise.</p>
            )}
          </>
        )}
      </div>
    </>
  )
}

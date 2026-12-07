// What the cleaner did to the uploaded file: a summary, each step, and the first rows
// before (as uploaded) and after cleaning.

import { Icon } from '../components/Icon'
import { SectionHeader } from '../components/PageHeader'
import type { CleanedDataset } from '../data/cleaning'

const PREVIEW_ROWS = 10
const MAX_EXAMPLES = 12
const ICON = { fix: 'check', info: 'info', warning: 'warning' } as const

// A simple table with a heading, used for both the raw and the cleaned rows.
function PreviewTable({ title, header, rows }: { title: string; header: string[]; rows: string[][] }) {
  return (
    <section className="data-preview" aria-label={title}>
      <h3>{title}</h3>
      <div className="table-container">
        <table>
          <thead>
            <tr>{header.map((h, i) => <th key={i}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>{header.map((_, c) => <td key={c}>{row[c] ?? ''}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function DataCleaningPage({ dataset }: { dataset: CleanedDataset }) {
  const { report, rows, columns } = dataset
  const names = columns.map((c) => c.name)

  return (
    <>
      <header className="page-header">
        <h1>Data cleaning</h1>
        <p>
          {report.rowsRead.toLocaleString('en-US')} rows read, {report.rowsKept.toLocaleString('en-US')} kept ·{' '}
          {report.cellsFixed.toLocaleString('en-US')} cells fixed · {report.warningCount} {report.warningCount === 1 ? 'warning' : 'warnings'}
        </p>
      </header>

      <SectionHeader title="Raw vs cleaned" subtitle={`The first ${PREVIEW_ROWS} rows, before and after.`} />
      <PreviewTable
        title="Raw (as uploaded)"
        header={report.rawPreview.header}
        rows={report.rawPreview.rows.slice(0, PREVIEW_ROWS)}
      />
      <PreviewTable
        title="Cleaned"
        header={names}
        rows={rows.slice(0, PREVIEW_ROWS).map((row) => names.map((n) => String(row[n] ?? '')))}
      />

      <section className="cleaning-steps" aria-label="Cleaning steps">
        <SectionHeader title="What was done" subtitle="Each fix was applied automatically; nothing was changed in your file." />
        <ul>
          {report.steps.map((step, i) => (
            <li key={i} className={`step-${step.kind}`}>
              <span className="step-icon" aria-hidden="true"><Icon name={ICON[step.kind]} size={14} /></span>
              <div>
                <strong>{step.title}</strong>
                <span> ({step.count.toLocaleString('en-US')} {step.noun})</span>
                {step.detail && <p>{step.detail}</p>}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {report.changes.length > 0 && (
        <section className="data-preview" aria-label="Examples of changes">
          <h3>Examples of changes</h3>
          <div className="table-container">
            <table>
              <thead>
                <tr><th>Column</th><th>Before</th><th>After</th><th>Why</th></tr>
              </thead>
              <tbody>
                {report.changes.slice(0, MAX_EXAMPLES).map((c, i) => (
                  <tr key={i}>
                    <td>{c.column}</td><td>{c.before}</td><td>{c.after}</td><td>{c.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  )
}

// A slide-in panel on how far to trust the file: completeness per column, then what the
// cleaner changed, with the first rows before and after.

import { motion } from 'motion/react'
import { useEffect, useRef, type KeyboardEvent } from 'react'
import type { DashboardModel } from '../analysis'
import type { CleanedDataset } from '../data/cleaning'
import { DatasetSummaryPage } from '../pages/DatasetSummaryPage'
import { completenessLevel, formatNumber } from '../profiling'
import { Icon } from './Icon'
import { SectionHeader } from './PageHeader'
import { PreviewTable } from './PreviewTable'

const PREVIEW_ROWS = 10
const MAX_EXAMPLES = 12
const ICON = { fix: 'check', info: 'info', warning: 'warning' } as const
const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

type Props = { model: DashboardModel; dataset: CleanedDataset; onClose: () => void }

export function DataHealthPanel({ model, dataset, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { report, rows, columns } = dataset
  const names = columns.map((c) => c.name)

  // A modal <dialog> blocks the page behind it and gives focus back to the opener on close.
  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal()
  }, [])

  const close = () => dialog.current!.close() // fires onClose

  // Esc closes; Tab goes round inside the panel instead of leaving for the browser's own controls.
  const onKey = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }
    if (event.key !== 'Tab') return
    const items = [...dialog.current!.querySelectorAll<HTMLElement>(FOCUSABLE)]
    const edge = event.shiftKey ? items[0] : items[items.length - 1]
    if (document.activeElement !== edge) return
    event.preventDefault()
    items[event.shiftKey ? items.length - 1 : 0].focus()
  }

  return (
    <dialog ref={dialog} className="health-panel" aria-labelledby="health-title" onClose={onClose} onKeyDown={onKey}>
      <header className="health-panel-header">
        <h2 id="health-title">Data health</h2>
        <button type="button" className="health-close" aria-label="Close" autoFocus onClick={close}>
          <Icon name="close" />
        </button>
      </header>

      <div className="health-panel-body">
        <p>
          {report.rowsRead.toLocaleString('en-US')} rows read, {report.rowsKept.toLocaleString('en-US')} kept ·{' '}
          {report.cellsFixed.toLocaleString('en-US')} cells fixed · {report.warningCount} {report.warningCount === 1 ? 'warning' : 'warnings'}
        </p>

        <DatasetSummaryPage model={model} />

        <SectionHeader title="Column by column" subtitle="Filled cells, missing cells and unique values." />
        <section className="data-preview" aria-label="Column by column">
          <div className="table-container" tabIndex={0}>
            <table>
              <thead>
                <tr><th>Column</th><th>Completeness</th><th>Filled</th><th>Missing</th><th>Unique</th></tr>
              </thead>
              <tbody>
                {model.profiles.map((profile) => (
                  <tr key={profile.name}>
                    <td><strong>{profile.name}</strong></td>
                    <td>
                      <div className="meter">
                        <div className="meter-track">
                          <motion.div
                            className={`meter-fill meter-${completenessLevel(profile.completeness)}`}
                            initial={{ width: 0 }}
                            whileInView={{ width: `${profile.completeness}%` }}
                            viewport={{ once: true }}
                            transition={{ duration: 0.8, ease: 'easeOut' }}
                          />
                        </div>
                        <span>{profile.completeness.toFixed(0)}%</span>
                      </div>
                    </td>
                    <td>{formatNumber(profile.filled)}</td>
                    <td className={profile.missing > 0 ? 'cell-warn' : ''}>{formatNumber(profile.missing)}</td>
                    <td>{formatNumber(profile.unique)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="cleaning-steps" aria-label="Cleaning steps">
          <SectionHeader title="What was fixed" subtitle="Each fix was applied automatically; nothing was changed in your file." />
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

        <SectionHeader title="Raw vs cleaned" subtitle={`The first ${PREVIEW_ROWS} rows, before and after.`} />
        <PreviewTable title="Raw (as uploaded)" header={report.rawPreview.header} rows={report.rawPreview.rows.slice(0, PREVIEW_ROWS)} />
        <PreviewTable title="Cleaned" header={names} rows={rows.slice(0, PREVIEW_ROWS).map((row) => names.map((n) => String(row[n] ?? '')))} />

        {report.changes.length > 0 && (
          <PreviewTable
            title="Examples of changes"
            header={['Column', 'Before', 'After', 'Why']}
            rows={report.changes.slice(0, MAX_EXAMPLES).map((c) => [c.column, c.before, c.after, c.reason].map((v) => String(v ?? '')))}
          />
        )}
      </div>
    </dialog>
  )
}

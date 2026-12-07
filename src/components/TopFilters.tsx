// The top-bar controls: a search box that lists the matching rows as you type, and a period
// picker (financial or calendar year tabs with a grid of months). App owns the state; the charts
// and cards receive the resulting range and search text.

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ALL_TIME, monthLabel, monthsOf, periodLabel, yearsBetween, type Period } from '../data/periods'
import type { CleanedDataset } from '../data/cleaning'
import { cellMatches, matchesSearch, type Search } from '../data/planner'
import { Icon } from './Icon'

type Props = {
  dataset: CleanedDataset
  min?: string // first and last day in the data; the period picker is hidden without them
  max?: string
  period: Period
  onPeriod: (p: Period) => void
  search: Search
  onSearch: (s: Search) => void
}

const SHOWN = 8 // rows listed under the search box
const CELLS = 4 // columns shown for each listed row
const TABS = 3 // year tabs visible at once

// ---------- The period picker ----------

function PeriodPicker({ min, max, period, onPeriod }: { min: string; max: string; period: Period; onPeriod: (p: Period) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const type = period.type
  const years = yearsBetween(min, max, type) // newest first
  const [view, setView] = useState(period.year ?? years[0]) // the tab whose months are shown
  const [offset, setOffset] = useState(0) // first visible tab

  // Close on a click outside or Escape.
  useEffect(() => {
    if (!open) return
    const outside = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', outside)
      document.removeEventListener('keydown', key)
    }
  }, [open])

  const switchType = (t: 'fy' | 'year') => {
    const ys = yearsBetween(min, max, t)
    setView(ys[0])
    setOffset(0)
    onPeriod({ ...ALL_TIME, type: t })
  }
  const shown = years.slice(offset, offset + TABS)
  const months = monthsOf(view, type)
  const inData = (ym: string) => ym >= min.slice(0, 7) && ym <= max.slice(0, 7)

  return (
    <div className="period-box" ref={box}>
      <button type="button" className="period-button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="calendar" />
        <span>{periodLabel(period)}</span>
        <Icon name="chevronDown" size={14} />
      </button>

      {open && (
        <div className="period-popover" role="dialog" aria-label="Choose a period">
          <div className="period-type" role="group" aria-label="Year type">
            {(['fy', 'year'] as const).map((t) => (
              <button key={t} type="button" aria-pressed={type === t} className={type === t ? 'on' : ''} onClick={() => switchType(t)}>
                {t === 'fy' ? 'Financial' : 'Calendar'}
              </button>
            ))}
          </div>

          <div className="period-tabs">
            <button type="button" aria-label="Newer years" disabled={offset === 0} onClick={() => setOffset(offset - 1)}>
              <Icon name="chevronLeft" size={14} />
            </button>
            {shown.map((y) => (
              <button
                key={y}
                type="button"
                className={`period-tab${view === y ? ' view' : ''}${period.kind === 'year' && period.year === y ? ' on' : ''}`}
                aria-pressed={period.kind === 'year' && period.year === y}
                onClick={() => { setView(y); onPeriod({ ...period, kind: 'year', year: y }) }}
              >
                {type === 'fy' ? `FY ${String(y).slice(2)}-${String(y + 1).slice(2)}` : y}
              </button>
            ))}
            <button type="button" aria-label="Older years" disabled={offset + TABS >= years.length} onClick={() => setOffset(offset + 1)}>
              <Icon name="chevronRight" size={14} />
            </button>
          </div>

          <div className="period-months">
            {months.map((ym) => (
              <button
                key={ym}
                type="button"
                disabled={!inData(ym)}
                className={period.kind === 'month' && period.month === ym ? 'on' : ''}
                onClick={() => { onPeriod({ ...period, kind: 'month', month: ym, year: view }); setOpen(false) }}
              >
                {monthLabel(ym)}
              </button>
            ))}
          </div>

          <div className="period-foot">
            <button type="button" onClick={() => { onPeriod({ ...ALL_TIME, type }); setOpen(false) }}>All time</button>
            <button type="button" className={period.kind === 'custom' ? 'on' : ''} onClick={() => onPeriod({ ...period, kind: 'custom', from: period.from ?? min, to: period.to ?? max })}>
              Custom range
            </button>
          </div>
          {period.kind === 'custom' && (
            <div className="period-custom">
              <input type="date" aria-label="From" min={min} max={max} value={period.from ?? ''}
                onChange={(e) => onPeriod({ ...period, from: e.target.value || undefined })} />
              <span>to</span>
              <input type="date" aria-label="To" min={min} max={max} value={period.to ?? ''}
                onChange={(e) => onPeriod({ ...period, to: e.target.value || undefined })} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ---------- One row, in full ----------

// A side panel with every column of the row that was clicked. The cells that matched the search
// are marked.
function RowDetail({ dataset, picked, search, onClose }: {
  dataset: CleanedDataset
  picked: { row: CleanedDataset['rows'][number]; index: number }
  search: Search
  onClose: () => void
}) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [onClose])

  // A portal puts the panel on the page itself: inside the top bar, its blur effect would trap a fixed panel.
  return createPortal(
    <aside className="row-detail" aria-label="Row details">
      <header>
        <div>
          <strong>Row {picked.index + 1}</strong>
          <span> of {dataset.rows.length.toLocaleString('en-US')}</span>
        </div>
        <button type="button" aria-label="Close row details" onClick={onClose}><Icon name="close" size={14} /></button>
      </header>
      <dl>
        {dataset.columns.map((c) => {
          const v = picked.row[c.name]
          return (
            <div key={c.name} className={cellMatches(v, search) ? 'hit' : ''}>
              <dt>{c.name}</dt>
              <dd>{v === null || v === undefined || v === '' ? '–' : String(v)}</dd>
            </div>
          )
        })}
      </dl>
    </aside>,
    document.body
  )
}

// ---------- The whole top-bar group ----------

export function TopFilters({ dataset, min, max, period, onPeriod, search, onSearch }: Props) {
  const [focused, setFocused] = useState(false)
  const [picked, setPicked] = useState<{ row: CleanedDataset['rows'][number]; index: number } | null>(null)

  // The first few rows with the text in the chosen column(s). The scan stops once it has enough.
  const found = useMemo(() => {
    if (!search.text.trim()) return []
    const out: { row: (typeof dataset.rows)[number]; index: number }[] = []
    for (let index = 0; index < dataset.rows.length; index++) {
      if (matchesSearch(dataset.rows[index], search)) out.push({ row: dataset.rows[index], index })
      if (out.length === SHOWN) break
    }
    return out
  }, [dataset, search])

  return (
    <div className="top-filters">
      <div className="search-box">
        <Icon name="search" />
        <select
          className="search-column"
          aria-label="Search in"
          value={search.column ?? ''}
          onChange={(e) => onSearch({ ...search, column: e.target.value || undefined })}
        >
          <option value="">All columns</option>
          {dataset.columns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
        </select>
        <input
          type="search"
          aria-label="Search rows"
          placeholder={search.column ? `Search ${search.column}` : "Search rows"}
          value={search.text}
          onChange={(e) => onSearch({ ...search, text: e.target.value })}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        <button
          type="button"
          className={`search-exact${search.exact ? ' on' : ''}`}
          aria-pressed={!!search.exact}
          title="Exact match: the whole cell must equal the text"
          onClick={() => onSearch({ ...search, exact: !search.exact })}
        >
          Exact
        </button>
        {search.text && (
          <button type="button" className="search-clear" aria-label="Clear search" onMouseDown={(e) => e.preventDefault()} onClick={() => onSearch({ ...search, text: '' })}>
            <Icon name="close" size={14} />
          </button>
        )}
        {focused && search.text.trim() && (
          <div className="search-results" role="listbox" aria-label="Matching rows">
            {found.length === 0 ? (
              <p className="search-empty">No rows {search.exact ? 'equal' : 'contain'} “{search.text.trim()}”</p>
            ) : (
              <>
                {found.map(({ row, index }) => (
                  <button
                    key={index}
                    type="button"
                    className="search-row"
                    role="option"
                    aria-selected={picked?.index === index}
                    onMouseDown={(e) => e.preventDefault()} // keeps the box focused until the click lands
                    onClick={() => { setPicked({ row, index }); setFocused(false) }}
                  >
                    {dataset.columns.slice(0, CELLS).map((c) => (
                      <span key={c.name}>
                        <small>{c.name}</small>
                        {String(row[c.name] ?? '–')}
                      </span>
                    ))}
                  </button>
                ))}
                <p className="search-foot">
                  Showing the first {found.length}. Click a row to see all of it. Charts and cards below are filtered to every match.
                </p>
              </>
            )}
          </div>
        )}
      </div>

      {picked && <RowDetail dataset={dataset} picked={picked} search={search} onClose={() => setPicked(null)} />}
      {min && max && <PeriodPicker min={min} max={max} period={period} onPeriod={onPeriod} />}
    </div>
  )
}

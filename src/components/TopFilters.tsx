// The dashboard's two controls: a search box that lists the matching rows as you type, and a period
// picker (financial or calendar year tabs with a grid of months). App owns the state.

import { useEffect, useMemo, useRef, useState } from 'react'
import { ALL_TIME, fyStartMonth, monthLabel, monthsOf, periodLabel, yearLabel, yearsBetween, type Period } from '../data/periods'
import type { CleanedDataset } from '../data/cleaning'
import { matchesSearch, type Search } from '../data/planner'
import { Icon } from './Icon'

type SearchProps = {
  dataset: CleanedDataset
  search: Search
  onSearch: (s: Search) => void
}

const SHOWN = 8 // rows listed under the search box
const CELLS = 4 // columns shown for each listed row
const TABS = 3 // year tabs visible at once

// ---------- The period picker ----------

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function PeriodPicker({ min, max, period, onPeriod, onFyStart }: {
  min: string
  max: string
  period: Period
  onPeriod: (p: Period) => void
  onFyStart: (month: number) => void
}) {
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

          {type === 'fy' && (
            <label className="period-fy-start">
              Financial year starts in
              <select value={fyStartMonth()} onChange={(e) => onFyStart(Number(e.target.value))}>
                {MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
              </select>
            </label>
          )}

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
                {yearLabel(y, type)}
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

// ---------- The search box ----------

export function SearchBox({ dataset, search, onSearch }: SearchProps) {
  const [focused, setFocused] = useState(false)

  // The first few rows with the text in the chosen column(s). The scan stops once it has enough.
  const found = useMemo(() => {
    if (!search.text.trim()) return []
    const out: typeof dataset.rows = []
    for (const row of dataset.rows) {
      if (matchesSearch(row, search)) out.push(row)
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
                {found.map((row, i) => (
                  <div key={i} className="search-row" role="option" aria-selected={false}>
                    {dataset.columns.slice(0, CELLS).map((c) => (
                      <span key={c.name}>
                        <small>{c.name}</small>
                        {String(row[c.name] ?? '–')}
                      </span>
                    ))}
                  </div>
                ))}
                <p className="search-foot">
                  Showing the first {found.length}. Charts and cards below are filtered to every match.
                </p>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

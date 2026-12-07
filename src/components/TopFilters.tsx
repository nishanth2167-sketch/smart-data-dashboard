// The top-bar controls: a search box that lists the matching rows as you type, and a period
// picker. App owns the state; the charts and cards receive the resulting range and search text.

import { useMemo, useState } from 'react'
import { PRESETS, yearLabel, yearsBetween, type Preset } from '../data/periods'
import { matchesSearch, type Search } from '../data/planner'
import type { CleanedDataset } from '../data/cleaning'
import { Icon } from './Icon'

export type Period = { preset: Preset; from?: string; to?: string; year?: number }

type Props = {
  dataset: CleanedDataset
  hasDates: boolean // the picker is hidden when the file has no date column
  period: Period
  onPeriod: (p: Period) => void
  search: Search
  onSearch: (s: Search) => void
  min?: string // first and last day in the data, for the custom date inputs
  max?: string
}

const SHOWN = 8 // rows listed under the search box
const CELLS = 4 // columns shown for each listed row

export function TopFilters({ dataset, hasDates, period, onPeriod, search, onSearch, min, max }: Props) {
  const [focused, setFocused] = useState(false)

  // The first few rows with the text in any cell. The scan stops as soon as it has enough.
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
          placeholder={search.column ? `Search ${search.column}` : 'Search rows, e.g. a name or amount'}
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

      {hasDates && (
        <div className="period-box">
          <Icon name="calendar" />
          <select
            aria-label="Period"
            value={period.preset}
            onChange={(e) => onPeriod({ preset: e.target.value as Preset, from: min, to: max })}
          >
            {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          {(period.preset === 'year' || period.preset === 'fy') && min && max && (
            <select
              aria-label="Year"
              value={period.year ?? yearsBetween(min, max, period.preset)[0]}
              onChange={(e) => onPeriod({ ...period, year: Number(e.target.value) })}
            >
              {yearsBetween(min, max, period.preset).map((y) => (
                <option key={y} value={y}>{yearLabel(y, period.preset as 'year' | 'fy')}</option>
              ))}
            </select>
          )}
          {period.preset === 'custom' && (
            <>
              <input type="date" aria-label="From" min={min} max={max} value={period.from ?? ''}
                onChange={(e) => onPeriod({ ...period, from: e.target.value || undefined })} />
              <span>to</span>
              <input type="date" aria-label="To" min={min} max={max} value={period.to ?? ''}
                onChange={(e) => onPeriod({ ...period, to: e.target.value || undefined })} />
            </>
          )}
        </div>
      )}
    </div>
  )
}

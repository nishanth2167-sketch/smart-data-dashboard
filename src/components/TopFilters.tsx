// The top-bar controls: a period picker (presets or a custom range) and a search box.
// App owns the state; the charts just receive the resulting range and search text.

import { PRESETS, type Preset } from '../data/periods'

export type Period = { preset: Preset; from?: string; to?: string }

type Props = {
  hasDates: boolean // the picker is hidden when the file has no date column
  period: Period
  onPeriod: (p: Period) => void
  search: string
  onSearch: (text: string) => void
  min?: string // first and last day in the data, for the custom date inputs
  max?: string
}

export function TopFilters({ hasDates, period, onPeriod, search, onSearch, min, max }: Props) {
  return (
    <div className="top-filters">
      {hasDates && (
        <>
          <select
            aria-label="Period"
            value={period.preset}
            onChange={(e) => onPeriod({ preset: e.target.value as Preset, from: min, to: max })}
          >
            {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          {period.preset === 'custom' && (
            <>
              <input
                type="date"
                aria-label="From"
                min={min}
                max={max}
                value={period.from ?? ''}
                onChange={(e) => onPeriod({ ...period, from: e.target.value || undefined })}
              />
              <span>to</span>
              <input
                type="date"
                aria-label="To"
                min={min}
                max={max}
                value={period.to ?? ''}
                onChange={(e) => onPeriod({ ...period, to: e.target.value || undefined })}
              />
            </>
          )}
        </>
      )}
      <input
        type="search"
        aria-label="Search rows"
        placeholder="Search"
        value={search}
        onChange={(e) => onSearch(e.target.value)}
      />
    </div>
  )
}

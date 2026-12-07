// Draws the planner's charts with Apache ECharts, grouped into sections, with a filter bar
// (date range + category chips) that rebuilds every chart for the rows it keeps.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as echarts from 'echarts/core'
import {
  BarChart, GaugeChart, HeatmapChart, LineChart, PieChart, ScatterChart,
} from 'echarts/charts'
import {
  DataZoomComponent, GridComponent, LegendComponent, TooltipComponent, VisualMapComponent,
} from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { CleanedDataset } from '../data/cleaning'
import { filterRows, groupChanges, isRanged, refreshChart, type ChartSpec, type DashboardPlan, type RowFilter } from '../data/planner'
import { arrangeCharts, isTrend, pillText, topSix } from './arrange'
import { timeOrder } from '../data/periods'
import { EmptyState } from './EmptyState'
import { optionFor, type Pill } from './chartOptions'

// Only the pieces we use are bundled. (The heatmap needs VisualMap.)
echarts.use([
  LineChart, BarChart, PieChart, ScatterChart, HeatmapChart, GaugeChart,
  TooltipComponent, LegendComponent, GridComponent, DataZoomComponent, VisualMapComponent,
  CanvasRenderer,
])

export type Chips = Pick<RowFilter, 'dim' | 'keep'>

const MAX_CHIPS = 12 // a category with more values than this gets no chips
// Time charts and the heatmap need the full width.
const WIDE: ChartSpec['kind'][] = ['stackedLine', 'multiXAxisLine', 'line', 'heatmap']

// ---------- One ECharts canvas ----------

function EChart({ option, label }: { option: echarts.EChartsCoreOption; label: string }) {
  const box = useRef<HTMLDivElement>(null)
  const chart = useRef<echarts.ECharts | null>(null)

  // Create the chart once, follow the card's size, clean up when it leaves the page.
  useEffect(() => {
    const el = box.current!
    chart.current = echarts.init(el)
    const observer = new ResizeObserver(() => chart.current?.resize())
    observer.observe(el)
    return () => {
      observer.disconnect()
      chart.current?.dispose()
      chart.current = null
    }
  }, [])

  // New data: replace the old option completely (notMerge), ECharts animates the change.
  useEffect(() => {
    chart.current?.setOption(option, { notMerge: true })
  }, [option])

  return <div ref={box} className="ac-canvas" role="img" aria-label={label} />
}

// ---------- A chart card ----------

type Extra = {
  title?: string // a plainer question for the three main charts
  pills?: (Pill | undefined)[]
  compared?: string // the periods those changes compare
}

function ChartCard({ spec, title = spec.title, pills, compared }: { spec: ChartSpec } & Extra) {
  const option = useMemo(() => optionFor(spec, pills), [spec, pills])
  const label = [title.endsWith('?') ? title : `${title}.`, spec.insight, compared && `Changes compare ${compared}.`].filter(Boolean).join(' ')
  return (
    <>
      <header className="chart-card-header">
        <div>
          <h3>{title}</h3>
        </div>
      </header>
      <p className="ac-insight">{spec.insight}</p>
      {compared && <p className="ac-compared">Changes: {compared}</p>}
      <EChart option={option} label={label} />
      {spec.note && <p className="ac-note">{spec.note}</p>}
    </>
  )
}

// ---------- The whole chart area ----------

// The page owns the filter, so the cards (passed in as children) and the charts always agree.
export function AutoCharts({ dataset, plan, filter, onChips, onClear, children }: {
  dataset: CleanedDataset
  plan: DashboardPlan
  filter: RowFilter
  onChips: (chip: Chips) => void
  onClear: () => void // resets chips, search and period
  children?: ReactNode
}) {

  // Chips: the category with the fewest values (Region before Customer); yes/no columns last.
  const chips = useMemo(() => {
    let best: { dim: string; values: string[] } | null = null
    for (const role of [...plan.roles.filter((r) => r.role === 'dimension'), ...plan.roles.filter((r) => r.role === 'flag')]) {
      const values = new Set<string>()
      for (const row of dataset.rows) {
        const v = row[role.name]
        if (v !== null && v !== undefined && v !== '') values.add(String(v))
        if (values.size > MAX_CHIPS) break
      }
      if (values.size > MAX_CHIPS || (best && values.size >= best.values.length)) continue
      if (role.role === 'flag' && best) continue
      best = { dim: role.name, values: timeOrder([...values]) ?? [...values].sort() }
    }
    return best
  }, [dataset, plan.roles])

  // The rows that pass the filter, then every chart rebuilt from them.
  // shortcut: rebuilding runs on the main thread (about 3 s for 500k rows); move it to a
  // Web Worker if filtering huge files feels slow.
  const rows = useMemo(() => filterRows(dataset.rows, filter), [dataset, filter])
  const [open, setOpen] = useState(false)
  const filtered = rows !== dataset.rows
  const rebuild = (c: ChartSpec) => ({ plan: c, shown: filtered ? refreshChart(c, rows, { all: dataset.rows, filter }) : c })
  const layout = useMemo(() => arrangeCharts(plan, dataset.rows), [plan, dataset])
  // A quarter chart with only one group left is not drawn: on the main row the best of the others
  // takes its place, under "more" it is simply left out.
  const { main, rest } = useMemo(() => {
    const gone = (c: ReturnType<typeof rebuild>) => !c.shown && isRanged(c.plan, dataset.rows)
    const spare = layout.rest.flatMap((s) => s.charts).sort((a, b) => b.score - a.score)
    const used = new Set<ChartSpec>()
    const main = layout.main.map((c) => {
      let built = rebuild(c)
      while (gone(built) && spare.length) {
        const next = rebuild(spare.shift()!)
        if (!next.shown) continue
        used.add(next.plan)
        built = next
      }
      return built
    }).filter((c) => !gone(c))
    const rest = layout.rest
      .map((s) => ({ name: s.name, charts: s.charts.filter((c) => !used.has(c) && !(isRanged(c, dataset.rows) && gone(rebuild(c)))) }))
      .filter((s) => s.charts.length > 0)
    return { main, rest }
  }, [layout, rows, filter]) // eslint-disable-line react-hooks/exhaustive-deps
  const sections = useMemo(
    () => (open ? rest.map((s) => ({ name: s.name, charts: s.charts.map(rebuild) })) : []),
    [rest, open] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const more = rest.reduce((n, s) => n + s.charts.length, 0)

  // The extras of the three main charts: titles, change pills and the totals above the trend.
  const dressed = useMemo(() => main.map(({ plan: c, shown }) => {
    const extra: Extra = {}
    let spec = shown
    if (c.kind === 'multiXAxisLine' || c.kind === 'line') extra.title = `How is ${c.measures[0].name} changing?`
    if (c.kind === 'multiBar' && !c.date) extra.title = `How do ${c.measures.map((m) => m.name).join(' and ')} compare by ${shown?.by ?? c.dims[0]}?`
    if (spec?.kind === 'ranked') {
      spec = topSix(spec)
      const found = groupChanges(spec.measures[0], spec.dims[0], dataset.rows, filter)
      if (found?.changes.size) {
        extra.compared = found.label
        extra.pills = spec.labels.map((name) => {
          const hit = found.changes.get(name)
          if (!hit) return undefined
          return { tone: hit.tone, text: pillText(hit.change) }
        })
      }
    }
    return { plan: c, shown: spec, extra }
  }), [main, dataset, filter])

  const card = ({ plan: c, shown, extra }: ReturnType<typeof rebuild> & { extra?: Extra }, wide: boolean) => (
    <article key={c.id} className={`chart-card${wide ? ' wide' : ''}${isTrend(c) ? ' trend' : ''}`}>
      {shown ? (
        <ChartCard spec={shown} {...extra} />
      ) : (
        <>
          <header className="chart-card-header"><div><h3>{extra?.title ?? c.title}</h3></div></header>
          <p className="ac-empty">Not enough data for this chart with the current filters.</p>
        </>
      )}
    </article>
  )
  // The trend spans the page, and so does a half-width chart left on its own.
  const halves = dressed.filter((c) => !isTrend(c.plan))
  const isWide = (c: ChartSpec) => isTrend(c) || (halves.length % 2 === 1 && halves[halves.length - 1].plan === c)

  const toggleChip = (value: string) => {
    const keep = new Set(filter.keep ?? [])
    if (keep.has(value)) keep.delete(value)
    else keep.add(value)
    onChips({ dim: chips?.dim, keep: [...keep] })
  }

  return (
    <div className="ac">
      {(chips || filtered) && (
        <div className="ac-filters" role="group" aria-label="Filter the dashboard">
          {chips && (
            <div className="ac-chips">
              <span>{chips.dim}</span>
              {chips.values.map((v) => (
                <button
                  key={v}
                  type="button"
                  className={`ac-chip${filter.keep?.includes(v) ? ' on' : ''}`}
                  aria-pressed={!!filter.keep?.includes(v)}
                  onClick={() => toggleChip(v)}
                >
                  {v}
                </button>
              ))}
            </div>
          )}
          {filtered && (
            <span className="ac-count">Showing {rows.length.toLocaleString()} of {dataset.rows.length.toLocaleString()} rows</span>
          )}
          {filter.keep?.length ? (
            <button type="button" className="ac-clear" onClick={() => onChips({})}>Clear chips</button>
          ) : null}
        </div>
      )}

      {rows.length === 0 ? (
        <div className="ac-section" role="status">
          <EmptyState title="No rows match these filters" message="Try another period, search or chip." actionLabel="Clear filters" onAction={onClear} />
        </div>
      ) : (
        <>
          {children}

          <section className="ac-section">
            <h2 className="sr-only">Main charts</h2>
            <div className="chart-grid">{dressed.map((c) => card(c, isWide(c.plan)))}</div>
          </section>

          {more > 0 && (
            <details className="ac-more" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
              <summary>{open ? 'Hide' : 'Show'} {more} more {more === 1 ? 'chart' : 'charts'}</summary>
              {sections.map((section) => (
                <section key={section.name} className="ac-section">
                  <h2>{section.name}</h2>
                  <div className="chart-grid">
                    {section.charts.map((c) => card(c, WIDE.includes(c.plan.kind)))}
                  </div>
                </section>
              ))}
              {plan.notes.map((n) => <p key={n} className="ac-note">{n}</p>)}
            </details>
          )}
        </>
      )}
    </div>
  )
}

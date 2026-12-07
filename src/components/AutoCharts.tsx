// Draws the planner's charts with Apache ECharts, grouped into sections, with a filter bar
// (date range + category chips) that rebuilds every chart for the rows it keeps.

import { useEffect, useMemo, useRef, useState } from 'react'
import * as echarts from 'echarts/core'
import {
  BarChart, CandlestickChart, GaugeChart, HeatmapChart, LineChart, PieChart, RadarChart, ScatterChart,
} from 'echarts/charts'
import {
  DataZoomComponent, GridComponent, LegendComponent, RadarComponent, TooltipComponent, VisualMapComponent,
} from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { CleanedDataset } from '../data/cleaning'
import { filterRows, refreshChart, type ChartSpec, type DashboardPlan, type RowFilter, type Search } from '../data/planner'
import { optionFor } from './chartOptions'

// Only the pieces we use are bundled. (Radar needs RadarComponent, the heatmap needs VisualMap.)
echarts.use([
  LineChart, BarChart, PieChart, ScatterChart, HeatmapChart, RadarChart, CandlestickChart, GaugeChart,
  TooltipComponent, LegendComponent, GridComponent, DataZoomComponent, RadarComponent, VisualMapComponent,
  CanvasRenderer,
])

const MAX_CHIPS = 12 // a category with more values than this gets no chips
// Time charts and the heatmap need the full width.
const WIDE: ChartSpec['kind'][] = ['stackedLine', 'multiXAxisLine', 'candlestick', 'heatmap']

// ---------- One ECharts canvas ----------

function EChart({ option }: { option: echarts.EChartsCoreOption }) {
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

  return <div ref={box} className="ac-canvas" />
}

// ---------- A chart card ----------

function ChartCard({ spec }: { spec: ChartSpec }) {
  const option = useMemo(() => optionFor(spec), [spec])
  return (
    <>
      <header className="chart-card-header">
        <div>
          <h3>{spec.title}</h3>
          <p>{spec.why}</p>
        </div>
      </header>
      <EChart option={option} />
      <p className="ac-insight">{spec.insight}</p>
      {spec.note && <p className="ac-note">{spec.note}</p>}
    </>
  )
}

// ---------- The whole chart area ----------

// `period` and `search` come from the top bar; the category chips live here.
export function AutoCharts({ dataset, plan, period, search }: {
  dataset: CleanedDataset
  plan: DashboardPlan
  period: { from?: string; to?: string }
  search: Search
}) {
  const [chip, setChip] = useState<{ dim?: string; keep?: string[] }>({})
  const filter: RowFilter = useMemo(
    () => ({ ...chip, search, date: plan.timeline, from: period.from, to: period.to }),
    [chip, search, plan.timeline, period.from, period.to]
  )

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
      best = { dim: role.name, values: [...values].sort() }
    }
    return best
  }, [dataset, plan.roles])

  // The rows that pass the filter, then every chart rebuilt from them.
  // shortcut: rebuilding runs on the main thread (about 3 s for 500k rows); move it to a
  // Web Worker if filtering huge files feels slow.
  const rows = useMemo(() => filterRows(dataset.rows, filter), [dataset, filter])
  const sections = useMemo(
    () => plan.sections.map((s) => ({
      name: s.name,
      charts: s.charts.map((c) => ({ plan: c, shown: rows === dataset.rows ? c : refreshChart(c, rows) })),
    })),
    [plan, rows, dataset]
  )

  const toggleChip = (value: string) => {
    const keep = new Set(chip.keep ?? [])
    if (keep.has(value)) keep.delete(value)
    else keep.add(value)
    setChip({ dim: chips?.dim, keep: [...keep] })
  }
  const filtered = rows !== dataset.rows

  return (
    <div className="ac">
      {(chips || filtered) && (
        <div className="ac-filters" role="group" aria-label="Filter the charts">
          {chips && (
            <div className="ac-chips">
              <span>{chips.dim}</span>
              {chips.values.map((v) => (
                <button
                  key={v}
                  type="button"
                  className={`ac-chip${chip.keep?.includes(v) ? ' on' : ''}`}
                  aria-pressed={!!chip.keep?.includes(v)}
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
          {chip.keep?.length ? (
            <button type="button" className="ac-clear" onClick={() => setChip({})}>Clear chips</button>
          ) : null}
        </div>
      )}

      {sections.map((section) => (
        <section key={section.name} className="ac-section">
          <h2>{section.name}</h2>
          <div className="chart-grid">
            {section.charts.map(({ plan: c, shown }) => (
              <article key={c.id} className={`chart-card${WIDE.includes(c.kind) ? ' wide' : ''}`}>
                {shown ? (
                  <ChartCard spec={shown} />
                ) : (
                  <>
                    <header className="chart-card-header"><div><h3>{c.title}</h3></div></header>
                    <p className="ac-empty">Not enough data for this chart with the current filters.</p>
                  </>
                )}
              </article>
            ))}
          </div>
        </section>
      ))}

      {plan.notes.map((n) => <p key={n} className="ac-note">{n}</p>)}
    </div>
  )
}

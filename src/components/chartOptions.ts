// Turns one planner ChartSpec into an ECharts option object.
// One function per chart kind; the shared look (colours, axes, tooltip) is defined once at the top.

import type { EChartsCoreOption } from 'echarts/core'
import { isFolded } from '../data/periods'
import { formatValue, type ChartSpec, type MeasureRef } from '../data/planner'

// ---------- The look ----------

export const BLUE = '#6b7ff5' // the main series colour
const UP = '#1f9d55' // green: up / positive
const DOWN = '#d64545' // red: down / negative
const TEXT = '#101828'
const MUTED = '#5f6a7f'
const GRID_LINE = '#e8eaee'
const TRACK = '#f0f1f4'
const FONT = 'Inter, system-ui, sans-serif'
const AXIS_LINE = '#dde2ea'
// Blue, orange, teal, purple; extra series fall back to greys.
const PALETTE = [BLUE, '#ffa552', '#4ecdc4', '#a66cf0', '#6f7c96', '#b8c0cf']

// Tooltip text goes in as HTML, and names come from the user's file.
const esc = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

const fmtFor = (spec: ChartSpec, m?: MeasureRef) => (v: unknown) =>
  typeof v === 'number' ? formatValue(v, m?.format ?? spec.format, m?.currency ?? spec.currency) : String(v ?? '–')

function base(spec: ChartSpec, showLegend: boolean): EChartsCoreOption {
  return {
    color: PALETTE,
    animationDuration: 600,
    animationEasing: 'cubicOut',
    textStyle: { fontFamily: FONT, color: TEXT },
    tooltip: {
      backgroundColor: '#fff',
      borderColor: GRID_LINE,
      borderRadius: 12,
      padding: [10, 12],
      textStyle: { color: TEXT, fontSize: 13, fontFamily: FONT },
      valueFormatter: fmtFor(spec),
    },
    legend: showLegend
      ? { top: 0, right: 0, icon: 'circle', itemWidth: 8, itemHeight: 8, textStyle: { color: MUTED } }
      : undefined,
  }
}

const grid = (top = 36) => ({ left: 8, right: 16, top, bottom: 8, containLabel: true })

const categoryAxis = (labels: string[]) => ({
  type: 'category',
  data: labels,
  axisLine: { lineStyle: { color: AXIS_LINE } },
  axisTick: { show: false },
  axisLabel: { color: MUTED },
})

const valueAxis = (formatter: (v: unknown) => string) => ({
  type: 'value',
  splitLine: { lineStyle: { color: GRID_LINE, type: 'dashed' } },
  axisLabel: { color: MUTED, formatter },
})

// Long time axes get mouse-wheel zoom and a slim slider.
const zoom = (count: number) =>
  count > 24 ? [{ type: 'inside' }, { type: 'slider', height: 16, bottom: 0, borderColor: 'transparent' }] : undefined

const crosshair = { trigger: 'axis', axisPointer: { type: 'cross', lineStyle: { color: MUTED, width: 1 } } }

// ---------- One builder per chart kind ----------

type Make = (spec: ChartSpec) => EChartsCoreOption

const stackedLine: Make = (spec) => ({
  ...base(spec, true),
  tooltip: { ...(base(spec, true).tooltip as object), ...crosshair },
  grid: grid(),
  xAxis: { ...categoryAxis(spec.labels), boundaryGap: false },
  yAxis: valueAxis(fmtFor(spec)),
  dataZoom: zoom(spec.labels.length),
  series: spec.series.map((s) => ({
    type: 'line',
    name: s.name,
    data: s.values,
    stack: 'total',
    smooth: true,
    showSymbol: false,
    lineStyle: { width: 1.5 },
    areaStyle: { opacity: 0.12 },
  })),
})

const area = (rgb: string) => ({
  type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
  colorStops: [{ offset: 0, color: `rgba(${rgb}, 0.16)` }, { offset: 1, color: `rgba(${rgb}, 0)` }],
})
const dot = { symbol: 'circle', symbolSize: 9, showSymbol: false, emphasis: { itemStyle: { color: TEXT, borderColor: '#fff', borderWidth: 2 } } }
// The first trend is blue, the one beside it orange.
const solid = (second: boolean) => ({
  type: 'line', ...dot, lineStyle: { width: 1.5 },
  color: second ? PALETTE[1] : BLUE,
  areaStyle: { color: area(second ? '255, 165, 82' : '107, 127, 245') },
})

// A card naming the date and value where the dashed crosshair sits.
const hoverCard = (spec: ChartSpec, dateOf: (label: string, series: string) => string) => ({
  ...(base(spec, true).tooltip as object),
  trigger: 'axis',
  axisPointer: { type: 'line', lineStyle: { color: BLUE, width: 1, type: 'dashed' } },
  position: (point: number[], _p: unknown, _el: unknown, _r: unknown, size: { contentSize: number[]; viewSize: number[] }) => {
    const [x, y] = point, [w, h] = size.contentSize
    return [x + 10 + w > size.viewSize[0] ? x - w - 10 : x + 10, Math.max(0, y - h - 8)]
  },
  formatter: (items: { axisValue: string; seriesName: string; value: number | null }[]) =>
    items
      .filter((i) => typeof i.value === 'number')
      .map((i) => `<div style="color:${MUTED};font-size:12px">${esc(dateOf(i.axisValue, i.seriesName))}</div><b>${esc(spec.measures[0]?.name ?? 'Records')}: ${esc(fmtFor(spec)(i.value))}</b>`)
      .join(''),
})

const quietAxes = (spec: ChartSpec) => {
  const label = { color: MUTED, fontSize: 11 }
  return {
    grid: { left: 0, right: 0, top: 44, bottom: 4, containLabel: true },
    xAxis: { ...categoryAxis(spec.labels), boundaryGap: false, axisLine: { show: false }, axisLabel: { ...label, hideOverlap: true, showMaxLabel: false } },
    yAxis: { ...valueAxis(fmtFor(spec)), splitNumber: 3, splitLine: { show: false }, axisLabel: { ...label, formatter: fmtFor(spec), margin: 10 } },
  }
}

// This year as a filled line, last year dashed.
const multiXAxisLine = (spec: ChartSpec, second = false): EChartsCoreOption => {
  const [prev, cur] = spec.series
  return {
    ...base(spec, true),
    legend: { ...(base(spec, true).legend as object), data: [prev.name, cur.name] },
    tooltip: hoverCard(spec, (month, year) => `${month} ${year}`),
    ...quietAxes(spec),
    series: [
      { ...solid(second), name: cur.name, data: cur.values },
      { type: 'line', ...dot, name: prev.name, data: prev.values, lineStyle: { width: 1.25, type: 'dashed' }, color: MUTED },
    ],
  }
}

const trendLine = (spec: ChartSpec, second = false): EChartsCoreOption => ({
  ...base(spec, false),
  tooltip: hoverCard(spec, (date) => date),
  ...quietAxes(spec),
  dataZoom: zoom(spec.labels.length),
  series: [{ ...solid(second), name: spec.series[0].name, data: spec.series[0].values }],
})

// Side-by-side bars. Two different measures each get their own axis.
const multiBar: Make = (spec) => {
  // A second axis only when the units differ; the same units share one, so heights compare honestly.
  const twoMeasures = !spec.date && spec.measures.length === 2 && spec.measures[0].format !== spec.measures[1].format
  const bar = { type: 'bar', barMaxWidth: 24, barGap: '16%', itemStyle: { borderRadius: [5, 5, 0, 0] } }
  return {
    ...base(spec, true),
    tooltip: { ...(base(spec, true).tooltip as object), trigger: 'axis', axisPointer: { type: 'shadow' } },
    grid: grid(44),
    xAxis: { ...categoryAxis(spec.labels), axisLine: { show: false }, // Tilted on phones, where level names would run into each other.
    axisLabel: { color: MUTED, interval: 0, width: 80, overflow: 'truncate', rotate: globalThis.innerWidth < 650 ? 35 : 0 } },
    yAxis: twoMeasures
      ? spec.measures.map((m, i) => ({ ...valueAxis(fmtFor(spec, m)), splitLine: { show: i === 0, lineStyle: { color: GRID_LINE, type: 'dashed' } } }))
      : valueAxis(fmtFor(spec)),
    series: spec.series.map((s, i) => ({
      ...bar,
      name: s.name,
      data: s.values,
      yAxisIndex: twoMeasures ? i : 0,
      // Period comparison: the earlier period is the lighter shade.
      color: spec.date ? (i === 0 ? '#c9d0fb' : BLUE) : PALETTE[i],
      tooltip: twoMeasures ? { valueFormatter: fmtFor(spec, spec.measures[i]) } : undefined,
    })),
  }
}

const doughnut: Make = (spec) => ({
  ...base(spec, true),
  tooltip: { ...(base(spec, true).tooltip as object), trigger: 'item' },
  series: [{
    type: 'pie',
    name: spec.series[0].name,
    radius: ['52%', '76%'],
    center: ['50%', '56%'],
    itemStyle: { borderRadius: 6, borderColor: '#fff', borderWidth: 2 },
    label: { show: false },
    emphasis: { scale: true, scaleSize: 4 },
    data: spec.labels.map((name, i) => ({ name, value: spec.series[0].values[i] })),
  }],
})

// Half ring: progress towards the target. Green once the target is reached.
const halfDoughnut: Make = (spec) => {
  const [actual, target] = spec.series[0].values as number[]
  const share = target ? (actual / target) * 100 : 0
  return {
    ...base(spec, false),
    series: [{
      type: 'gauge',
      startAngle: 180,
      endAngle: 0,
      min: 0,
      max: Math.max(100, Math.ceil(share / 10) * 10),
      center: ['50%', '72%'],
      radius: '110%',
      progress: { show: true, roundCap: true, width: 18, itemStyle: { color: share >= 100 ? UP : BLUE } },
      axisLine: { roundCap: true, lineStyle: { width: 18, color: [[1, GRID_LINE]] } },
      pointer: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: { show: false },
      title: { offsetCenter: [0, '18%'], color: MUTED, fontSize: 13 },
      detail: { offsetCenter: [0, '-12%'], fontSize: 28, fontWeight: 600, color: TEXT, formatter: '{value}%' },
      data: [{ value: Math.round(share), name: `of ${spec.measures[1].name}` }],
    }],
  }
}

// Stacked bars with an invisible base so each step floats where the previous one ended.
const waterfall: Make = (spec) => {
  const changes = spec.series[0].values as number[]
  const last = changes.length - 1
  const baseline: number[] = []
  const height: { value: number; itemStyle: { color: string } }[] = []
  let running = 0
  changes.forEach((v, i) => {
    if (i === 0 || i === last) {
      // First (revenue) and last (profit) are whole bars from zero.
      baseline.push(0)
      height.push({ value: v, itemStyle: { color: BLUE } })
      running = v
      return
    }
    const next = running + v
    baseline.push(Math.min(running, next))
    height.push({ value: Math.abs(v), itemStyle: { color: v >= 0 ? UP : DOWN } })
    running = next
  })
  const fmt = fmtFor(spec)
  return {
    ...base(spec, false),
    tooltip: {
      ...(base(spec, false).tooltip as object),
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (items: { dataIndex: number }[]) => {
        const i = items[0].dataIndex
        return `${esc(spec.labels[i])}: <b>${fmt(changes[i])}</b>`
      },
    },
    grid: grid(16),
    xAxis: categoryAxis(spec.labels),
    yAxis: valueAxis(fmt),
    series: [
      { type: 'bar', stack: 'w', data: baseline, itemStyle: { color: 'transparent' }, emphasis: { disabled: true } },
      {
        type: 'bar', stack: 'w', data: height, barMaxWidth: 36,
        itemStyle: { borderRadius: 4 },
        label: { show: true, position: 'top', color: MUTED, formatter: (p: { dataIndex: number }) => fmt(changes[p.dataIndex]) },
      },
    ],
  }
}

const heatmap: Make = (spec) => {
  const cells: [number, number, number][] = []
  spec.series.forEach((row, y) => row.values.forEach((v, x) => { if (v !== null) cells.push([x, y, v]) }))
  const values = cells.map((c) => c[2])
  return {
    ...base(spec, false),
    tooltip: {
      ...(base(spec, false).tooltip as object),
      formatter: (p: { value: [number, number, number] }) =>
        `${esc(spec.labels[p.value[0]])} × ${esc(spec.series[p.value[1]].name)}: <b>${fmtFor(spec)(p.value[2])}</b>`,
    },
    grid: { ...grid(8), bottom: 44 },
    xAxis: { ...categoryAxis(spec.labels), splitArea: { show: false } },
    yAxis: { ...categoryAxis(spec.series.map((s) => s.name)), splitArea: { show: false } },
    visualMap: {
      min: Math.min(...values),
      max: Math.max(...values),
      orient: 'horizontal',
      left: 'center',
      bottom: 0,
      itemHeight: 120,
      itemWidth: 10,
      textStyle: { color: MUTED },
      formatter: fmtFor(spec),
      inRange: { color: ['#eef2fd', BLUE] },
    },
    series: [{ type: 'heatmap', data: cells, itemStyle: { borderColor: '#fff', borderWidth: 2, borderRadius: 3 } }],
  }
}

// Points plus the best-fit line from the planner.
const scatter: Make = (spec) => {
  const [xm, ym] = spec.measures
  const points = spec.points ?? []
  const xs = points.map((p) => p[0])
  const lo = Math.min(...xs), hi = Math.max(...xs)
  const { slope, intercept } = spec.trend ?? { slope: 0, intercept: 0 }
  return {
    ...base(spec, false),
    tooltip: {
      ...(base(spec, false).tooltip as object),
      trigger: 'item',
      formatter: (p: { value: [number, number] }) =>
        `${esc(xm.name)}: <b>${fmtFor(spec, xm)(p.value[0])}</b><br/>${esc(ym.name)}: <b>${fmtFor(spec, ym)(p.value[1])}</b>`,
    },
    grid: grid(16),
    xAxis: { ...valueAxis(fmtFor(spec, xm)), scale: true, name: xm.name, nameLocation: 'middle', nameGap: 28, nameTextStyle: { color: MUTED } },
    yAxis: { ...valueAxis(fmtFor(spec, ym)), scale: true },
    series: [
      { type: 'scatter', data: points, symbolSize: 6, itemStyle: { color: BLUE, opacity: 0.45 } },
      {
        type: 'line', data: [[lo, slope * lo + intercept], [hi, slope * hi + intercept]],
        showSymbol: false, silent: true, lineStyle: { width: 1.5, type: 'dashed', color: TEXT }, tooltip: { show: false },
      },
    ],
  }
}

const histogram: Make = (spec) => ({
  ...base(spec, false),
  tooltip: { ...(base(spec, false).tooltip as object), trigger: 'axis', axisPointer: { type: 'shadow' } },
  grid: grid(16),
  xAxis: categoryAxis(spec.labels),
  yAxis: valueAxis(fmtFor(spec)),
  series: [{ type: 'bar', data: spec.series[0].values, barCategoryGap: '4%', itemStyle: { color: BLUE, borderRadius: [3, 3, 0, 0] } }],
})

// Sorted rows: name on the left, value and change on the right, a striped bar underneath.
const ROW_COLOURS = ['#4f9cf9', '#a66cf0', '#4ecdc4', BLUE, '#ffa552', '#6b9bf7']

const ranked = (spec: ChartSpec, pills: (Pill | undefined)[] = []): EChartsCoreOption => {
  const values = spec.series[0].values as number[]
  // "Other" is text only: as a sum of many it would dwarf the bars, so the scale is the largest named one.
  const bars = values.map((v, i) => (isFolded(spec.labels[i]) ? null : v))
  const max = Math.max(...bars.map((v) => v ?? 0), 0) * 1.08 || 1
  const colour = (i: number) => ROW_COLOURS[i % ROW_COLOURS.length]
  const rows = {
    type: 'category', data: spec.labels, inverse: true,
    axisLine: { show: false }, axisTick: { show: false },
  }
  const text = { interval: 0, inside: true, margin: 0, verticalAlign: 'bottom', padding: [0, 0, 11, 0], color: TEXT, fontSize: 13, fontWeight: 500 }
  const change = (color: string) => ({ color, fontSize: 12, fontWeight: 500, width: 62, align: 'right' })
  // The gap and the tick are extra pieces stacked on the bar.
  const piece = (size: number, filled: boolean) => ({
    type: 'bar', stack: 'row', z: 3, barGap: '-100%', silent: true, tooltip: { show: false },
    data: bars.map((v, i) => ({ value: v === null ? null : v > 0 ? size : 0, itemStyle: { color: filled ? colour(i) : '#fff' } })),
  })
  return {
    ...base(spec, false),
    tooltip: { ...(base(spec, false).tooltip as object), trigger: 'item' },
    grid: { left: 0, right: 0, top: 26, bottom: 0 },
    xAxis: { type: 'value', show: false, max: max * 1.02 },
    yAxis: [
      { ...rows, axisLabel: { ...text, align: 'left', width: 150, overflow: 'truncate' } },
      {
        ...rows,
        position: 'right',
        axisLabel: {
          ...text,
          align: 'right',
          formatter: (_: string, i: number) =>
            `{value|${fmtFor(spec)(values[i])}}` + (pills[i] ? `{${pills[i].tone}|${pills[i].text}}` : ''),
          rich: {
            value: { color: TEXT, fontWeight: 600, fontSize: 13 },
            good: change('#12a150'),
            bad: change('#d92d20'),
            flat: change(MUTED),
          },
        },
      },
    ],
    series: [
      {
        // The track: its own series behind the bar, so a row without a bar has no empty track either.
        type: 'bar', silent: true, tooltip: { show: false }, z: 1, barWidth: 15, barGap: '-100%',
        data: bars.map((v) => ({ value: v === null ? null : max * 1.02, itemStyle: { color: TRACK, borderRadius: 4 } })),
      },
      {
        type: 'bar',
        stack: 'row',
        z: 3,
        name: spec.series[0].name,
        barWidth: 15,
        barGap: '-100%',
        data: bars.map((v, i) => ({ value: v, itemStyle: { color: colour(i), borderRadius: 4 } })),
        itemStyle: {
          decal: { symbol: 'rect', color: 'rgba(255, 255, 255, 0.18)', dashArrayX: [1, 0], dashArrayY: [3, 4], rotation: -Math.PI / 4 },
        },
      },
      piece(max * 0.008, false),
      piece(max * 0.007, true),
    ],
  }
}

// Horizontal bars: share of empty cells per column, worst first.
const completeness: Make = (spec) => ({
  ...base(spec, false),
  tooltip: { ...(base(spec, false).tooltip as object), trigger: 'axis', axisPointer: { type: 'shadow' } },
  grid: grid(8),
  xAxis: { ...valueAxis(fmtFor(spec)), max: 100 },
  yAxis: { ...categoryAxis(spec.labels), inverse: true },
  series: [{ type: 'bar', data: spec.series[0].values, barMaxWidth: 14, itemStyle: { color: DOWN, borderRadius: [0, 4, 4, 0] } }],
})

const MAKERS: Record<ChartSpec['kind'], Make> = {
  stackedLine, multiXAxisLine: (spec) => multiXAxisLine(spec), line: (spec) => trendLine(spec), ranked, multiBar, doughnut, halfDoughnut,
  waterfall, heatmap, scatter, histogram, completeness,
}

export type Pill = { text: string; tone: 'good' | 'bad' | 'flat' }

// `pills` are the changes beside the ranked bars, one per row. `second` colours the trend drawn beside the first.
export const optionFor = (spec: ChartSpec, pills?: (Pill | undefined)[], second = false): EChartsCoreOption => {
  if (spec.kind === 'ranked') return ranked(spec, pills)
  if (second && spec.kind === 'line') return trendLine(spec, true)
  if (second && spec.kind === 'multiXAxisLine') return multiXAxisLine(spec, true)
  return MAKERS[spec.kind](spec)
}

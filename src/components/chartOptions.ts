// Turns one planner ChartSpec into an ECharts option object.
// One function per chart kind; the shared look (colours, axes, tooltip) is defined once at the top.

import type { EChartsCoreOption } from 'echarts/core'
import { formatValue, type ChartSpec, type MeasureRef } from '../data/planner'

// ---------- The look ----------

export const BLUE = '#5574e8' // the one accent colour
const UP = '#1f9d55' // green: up / positive
const DOWN = '#d64545' // red: down / negative
const TEXT = '#172033'
const MUTED = '#8a94a6'
const GRID_LINE = '#eef1f6'
const AXIS_LINE = '#dde2ea'
// Extra series get lighter and darker shades of the accent, then greys, so the page keeps one hue.
const PALETTE = [BLUE, '#9aabf2', '#2f4bb8', '#c9d2f8', '#6f7c96', '#b8c0cf']

const fmtFor = (spec: ChartSpec, m?: MeasureRef) => (v: unknown) =>
  typeof v === 'number' ? formatValue(v, m?.format ?? spec.format, m?.currency ?? spec.currency) : String(v ?? '–')

function base(spec: ChartSpec, showLegend: boolean): EChartsCoreOption {
  return {
    color: PALETTE,
    animationDuration: 600,
    animationEasing: 'cubicOut',
    textStyle: { fontFamily: 'inherit', color: TEXT },
    tooltip: {
      backgroundColor: '#fff',
      borderColor: '#e5e9f0',
      textStyle: { color: TEXT, fontSize: 13 },
      valueFormatter: fmtFor(spec),
    },
    legend: showLegend
      ? { top: 0, left: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, textStyle: { color: MUTED } }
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
  splitLine: { lineStyle: { color: GRID_LINE } },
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

// Two x axes: this year on the bottom, last year on top, so each line keeps its own dates.
const multiXAxisLine: Make = (spec) => {
  const [prev, cur] = spec.series
  return {
    ...base(spec, true),
    tooltip: { ...(base(spec, true).tooltip as object), ...crosshair },
    grid: grid(48),
    xAxis: [
      { ...categoryAxis(spec.labels.map((m) => `${m} ${cur.name}`)), boundaryGap: false },
      { ...categoryAxis(spec.labels.map((m) => `${m} ${prev.name}`)), boundaryGap: false, position: 'top' },
    ],
    yAxis: valueAxis(fmtFor(spec)),
    series: [
      { type: 'line', name: cur.name, data: cur.values, smooth: true, showSymbol: false, lineStyle: { width: 2 }, color: BLUE },
      {
        type: 'line', name: prev.name, data: prev.values, xAxisIndex: 1, smooth: true, showSymbol: false,
        lineStyle: { width: 1.5, type: 'dashed' }, color: MUTED,
      },
    ],
  }
}

// Candles (green when the period closed higher than it opened) plus the moving average.
const candlestick: Make = (spec) => {
  const [open, close, low, high, avg] = spec.series
  return {
    ...base(spec, true),
    tooltip: { ...(base(spec, true).tooltip as object), ...crosshair },
    grid: grid(),
    xAxis: categoryAxis(spec.labels),
    yAxis: { ...valueAxis(fmtFor(spec)), scale: true },
    dataZoom: zoom(spec.labels.length),
    series: [
      {
        type: 'candlestick',
        name: spec.measures[0].name,
        // ECharts wants [open, close, low, high] per period
        data: spec.labels.map((_, i) => [open.values[i], close.values[i], low.values[i], high.values[i]]),
        itemStyle: { color: UP, color0: DOWN, borderColor: UP, borderColor0: DOWN },
      },
      { type: 'line', name: avg.name, data: avg.values, smooth: true, showSymbol: false, lineStyle: { width: 1.5 }, color: BLUE },
    ],
  }
}

// Side-by-side bars. Two different measures each get their own axis.
const multiBar: Make = (spec) => {
  const twoMeasures = !spec.date && spec.measures.length === 2
  const bar = { type: 'bar', barMaxWidth: 18, itemStyle: { borderRadius: [4, 4, 0, 0] } }
  return {
    ...base(spec, true),
    tooltip: { ...(base(spec, true).tooltip as object), trigger: 'axis', axisPointer: { type: 'shadow' } },
    grid: grid(),
    xAxis: categoryAxis(spec.labels),
    yAxis: twoMeasures
      ? spec.measures.map((m, i) => ({ ...valueAxis(fmtFor(spec, m)), splitLine: { show: i === 0, lineStyle: { color: GRID_LINE } } }))
      : valueAxis(fmtFor(spec)),
    series: spec.series.map((s, i) => ({
      ...bar,
      name: s.name,
      data: s.values,
      yAxisIndex: twoMeasures ? i : 0,
      // Period comparison: the earlier period is the lighter shade.
      color: spec.date ? (i === 0 ? '#c9d2f8' : BLUE) : PALETTE[i],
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

// 3 to 8 axes, each scaled 0-100 by the planner.
const radar: Make = (spec) => ({
  ...base(spec, true),
  tooltip: { ...(base(spec, true).tooltip as object), trigger: 'item', valueFormatter: (v: unknown) => `${v} / 100` },
  radar: {
    indicator: spec.labels.map((name) => ({ name, max: 100 })),
    center: ['50%', '58%'],
    radius: '62%',
    axisName: { color: MUTED },
    splitLine: { lineStyle: { color: GRID_LINE } },
    splitArea: { show: false },
    axisLine: { lineStyle: { color: GRID_LINE } },
  },
  series: [{
    type: 'radar',
    symbol: 'none',
    lineStyle: { width: 1.5 },
    areaStyle: { opacity: 0.08 },
    data: spec.series.map((s) => ({ name: s.name, value: s.values })),
  }],
})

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
        return `${spec.labels[i]}: <b>${fmt(changes[i])}</b>`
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
        `${spec.labels[p.value[0]]} × ${spec.series[p.value[1]].name}: <b>${fmtFor(spec)(p.value[2])}</b>`,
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
        `${xm.name}: <b>${fmtFor(spec, xm)(p.value[0])}</b><br/>${ym.name}: <b>${fmtFor(spec, ym)(p.value[1])}</b>`,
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
  stackedLine, multiXAxisLine, candlestick, multiBar, doughnut, halfDoughnut,
  radar, waterfall, heatmap, scatter, histogram, completeness,
}

export const optionFor = (spec: ChartSpec): EChartsCoreOption => MAKERS[spec.kind](spec)

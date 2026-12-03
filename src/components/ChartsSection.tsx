import { useMemo, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { StaggerGroup, StaggerItem } from './Reveal'
import {
  averageByCategory,
  buildHistogram,
  countValues,
  formatCompact,
  formatNumber,
  type ColumnProfile,
  type DataRow,
} from '../profiling'

const PALETTE = [
  '#5574e8',
  '#8b5cf6',
  '#27a068',
  '#f59e0b',
  '#e5484d',
  '#14b8a6',
  '#ec4899',
  '#64748b',
]

const AXIS_TICK = { fill: '#788296', fontSize: 12 }

type Slice = { label: string; count: number }

// Keep charts readable: show the biggest groups, merge the rest into "Other"
function groupWithOther(entries: Slice[], max: number): Slice[] {
  if (entries.length <= max) return entries

  const head = entries.slice(0, max - 1)
  const otherCount = entries
    .slice(max - 1)
    .reduce((sum, entry) => sum + entry.count, 0)

  return [...head, { label: 'Other', count: otherCount }]
}

function shorten(text: string, max = 14): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

// If the chosen column no longer exists (new file), fall back to the first one
function pick(options: string[], choice: string): string {
  return options.includes(choice) ? choice : (options[0] ?? '')
}

// ---------- Small building blocks ----------

type TooltipItem = { value?: unknown; payload?: { label?: unknown } }

// The dark popup that appears when you hover a bar or slice
function ChartTooltip({
  active,
  payload,
  valueLabel,
}: {
  active?: boolean
  payload?: readonly TooltipItem[]
  valueLabel: string
}) {
  if (!active || !payload || payload.length === 0) return null

  const item = payload[0]
  const value =
    typeof item.value === 'number'
      ? formatNumber(item.value)
      : String(item.value ?? '')

  return (
    <div className="chart-tooltip">
      <strong>{String(item.payload?.label ?? '')}</strong>
      <span>
        {valueLabel}: {value}
      </span>
    </div>
  )
}

// Pill-shaped tabs with a highlight that slides to the chosen option
function PillTabs({
  id,
  options,
  value,
  onChange,
}: {
  id: string
  options: string[]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className="pill-tabs" role="tablist">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          role="tab"
          aria-selected={option === value}
          className={`pill${option === value ? ' active' : ''}`}
          onClick={() => onChange(option)}
        >
          {option === value && (
            <motion.span
              layoutId={`pill-${id}`}
              className="pill-bg"
              transition={{ type: 'spring', stiffness: 400, damping: 32 }}
            />
          )}
          <span className="pill-label">{option}</span>
        </button>
      ))}
    </div>
  )
}

function ChartCard({
  title,
  subtitle,
  controls,
  insight,
  wide = false,
  children,
}: {
  title: string
  subtitle: string
  controls?: ReactNode
  insight: string
  wide?: boolean
  children: ReactNode
}) {
  return (
    <StaggerItem className={`chart-card${wide ? ' wide' : ''}`}>
      <div className="chart-card-header">
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
        {controls && <div className="chart-controls">{controls}</div>}
      </div>

      {children}

      <p className="chart-insight">
        <span className="insight-tag">Insight</span>
        {insight}
      </p>
    </StaggerItem>
  )
}

// ---------- The charts section ----------

export function ChartsSection({
  data,
  profiles,
}: {
  data: DataRow[]
  profiles: ColumnProfile[]
}) {
  const reduceMotion = useReducedMotion()
  const animateCharts = !reduceMotion

  const categoryColumns = profiles
    .filter((p) => p.basicType === 'Category')
    .map((p) => p.name)
  const numericColumns = profiles
    .filter((p) => p.numeric !== null)
    .map((p) => p.name)

  const [categoryChoice, setCategoryChoice] = useState('')
  const [numericChoice, setNumericChoice] = useState('')
  const [measureChoice, setMeasureChoice] = useState('')
  const [groupChoice, setGroupChoice] = useState('')
  const [mode, setMode] = useState('Bar')

  const activeCategory = pick(categoryColumns, categoryChoice)
  const activeNumeric = pick(numericColumns, numericChoice)
  const activeMeasure = pick(numericColumns, measureChoice)
  const activeGroup = pick(categoryColumns, groupChoice)

  const categoryData = useMemo(
    () =>
      activeCategory
        ? groupWithOther(countValues(data.map((row) => row[activeCategory])), 8)
        : [],
    [data, activeCategory]
  )

  const histogram = useMemo(
    () =>
      activeNumeric
        ? buildHistogram(data.map((row) => row[activeNumeric]))
        : [],
    [data, activeNumeric]
  )

  const averages = useMemo(
    () =>
      activeMeasure && activeGroup
        ? averageByCategory(data, activeGroup, activeMeasure)
        : [],
    [data, activeMeasure, activeGroup]
  )

  // ----- Plain-English insights -----
  const categoryTotal = categoryData.reduce((sum, item) => sum + item.count, 0)
  const topCategory = categoryData[0]
  const categoryInsight = topCategory
    ? `${topCategory.label} is the most common ${activeCategory} (${Math.round(
        (topCategory.count / categoryTotal) * 100
      )}% of filled rows).`
    : ''

  const histogramTotal = histogram.reduce((sum, bin) => sum + bin.count, 0)
  const busiestBin = histogram.reduce<(typeof histogram)[number] | null>(
    (best, bin) => (best === null || bin.count > best.count ? bin : best),
    null
  )
  const histogramInsight =
    histogram.length === 1
      ? `Every ${activeNumeric} value is ${histogram[0].label}.`
      : busiestBin
        ? `The busiest range for ${activeNumeric} is ${busiestBin.label}, with ${busiestBin.count} of ${histogramTotal} values.`
        : ''

  const bestGroup = averages[0]
  const averageInsight = bestGroup
    ? `${bestGroup.label} has the highest average ${activeMeasure} (${formatNumber(
        bestGroup.average
      )}).`
    : ''

  const hasCategory = categoryColumns.length > 0
  const hasNumeric = numericColumns.length > 0

  return (
    <>
      {!hasCategory && !hasNumeric && (
        <p className="chart-empty">
          No chartable columns were found. Charts need at least one number or
          category column.
        </p>
      )}

      <StaggerGroup className="chart-grid">
        {/* ---- Chart 1: category distribution ---- */}
        {hasCategory && (
          <ChartCard
            title={`${activeCategory} distribution`}
            subtitle="How many rows fall into each group"
            insight={categoryInsight}
            controls={
              <>
                {categoryColumns.length > 1 && (
                  <PillTabs
                    id="category-column"
                    options={categoryColumns}
                    value={activeCategory}
                    onChange={setCategoryChoice}
                  />
                )}
                <PillTabs
                  id="chart-mode"
                  options={['Bar', 'Donut']}
                  value={mode}
                  onChange={setMode}
                />
              </>
            }
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`${activeCategory}-${mode}`}
                className="chart-body"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
              >
                {mode === 'Bar' ? (
                  <ResponsiveContainer
                    width="100%"
                    height={Math.max(220, categoryData.length * 44)}
                  >
                    <BarChart
                      data={categoryData}
                      layout="vertical"
                      margin={{ top: 4, right: 24, left: 8, bottom: 4 }}
                    >
                      <defs>
                        <linearGradient id="gradCategory" x1="0" y1="0" x2="1" y2="0">
                          <stop offset="0%" stopColor="#8b5cf6" />
                          <stop offset="100%" stopColor="#5574e8" />
                        </linearGradient>
                      </defs>
                      <CartesianGrid horizontal={false} strokeDasharray="3 3" stroke="#e9edf5" />
                      <XAxis
                        type="number"
                        allowDecimals={false}
                        tickLine={false}
                        axisLine={false}
                        tick={AXIS_TICK}
                      />
                      <YAxis
                        type="category"
                        dataKey="label"
                        width={100}
                        tickLine={false}
                        axisLine={false}
                        tick={AXIS_TICK}
                        tickFormatter={(value) => shorten(String(value))}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(85, 116, 232, 0.08)' }}
                        content={<ChartTooltip valueLabel="Rows" />}
                      />
                      <Bar
                        dataKey="count"
                        fill="url(#gradCategory)"
                        radius={[0, 8, 8, 0]}
                        barSize={22}
                        isAnimationActive={animateCharts}
                        animationDuration={900}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="donut-wrap">
                    <div className="donut-chart">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={categoryData}
                            dataKey="count"
                            nameKey="label"
                            innerRadius={66}
                            outerRadius={100}
                            paddingAngle={3}
                            cornerRadius={6}
                            stroke="none"
                            isAnimationActive={animateCharts}
                            animationDuration={900}
                          >
                            {categoryData.map((entry, index) => (
                              <Cell
                                key={entry.label}
                                fill={PALETTE[index % PALETTE.length]}
                              />
                            ))}
                          </Pie>
                          <Tooltip content={<ChartTooltip valueLabel="Rows" />} />
                        </PieChart>
                      </ResponsiveContainer>

                      <div className="donut-center">
                        <strong>{formatNumber(categoryTotal)}</strong>
                        <span>rows</span>
                      </div>
                    </div>

                    <ul className="legend-list">
                      {categoryData.map((entry, index) => (
                        <li key={entry.label}>
                          <span
                            className="legend-dot"
                            style={{ background: PALETTE[index % PALETTE.length] }}
                          />
                          {shorten(entry.label, 18)}
                          <span className="legend-count">{entry.count}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </ChartCard>
        )}

        {/* ---- Chart 2: numeric distribution (histogram) ---- */}
        {hasNumeric && (
          <ChartCard
            title={`${activeNumeric} distribution`}
            subtitle="How the values are spread across ranges"
            insight={histogramInsight}
            controls={
              numericColumns.length > 1 ? (
                <PillTabs
                  id="numeric-column"
                  options={numericColumns}
                  value={activeNumeric}
                  onChange={setNumericChoice}
                />
              ) : undefined
            }
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeNumeric}
                className="chart-body"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
              >
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart
                    data={histogram}
                    margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
                    barCategoryGap="12%"
                  >
                    <defs>
                      <linearGradient id="gradHistogram" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#5574e8" />
                        <stop offset="100%" stopColor="#8b5cf6" stopOpacity={0.75} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e9edf5" />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      tick={{ ...AXIS_TICK, fontSize: 11 }}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      allowDecimals={false}
                      tickLine={false}
                      axisLine={false}
                      tick={AXIS_TICK}
                      width={32}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(85, 116, 232, 0.08)' }}
                      content={<ChartTooltip valueLabel="Rows" />}
                    />
                    <Bar
                      dataKey="count"
                      fill="url(#gradHistogram)"
                      radius={[8, 8, 0, 0]}
                      isAnimationActive={animateCharts}
                      animationDuration={900}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </motion.div>
            </AnimatePresence>
          </ChartCard>
        )}

        {/* ---- Chart 3: average of a number, per category ---- */}
        {hasCategory && hasNumeric && (
          <ChartCard
            wide
            title={`Average ${activeMeasure} by ${activeGroup}`}
            subtitle="Compare groups: pick what to measure and how to group it"
            insight={averageInsight}
            controls={
              <div className="select-row">
                <label className="select-field">
                  Measure
                  <select
                    value={activeMeasure}
                    onChange={(event) => setMeasureChoice(event.target.value)}
                  >
                    {numericColumns.map((column) => (
                      <option key={column} value={column}>
                        {column}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="select-field">
                  Group by
                  <select
                    value={activeGroup}
                    onChange={(event) => setGroupChoice(event.target.value)}
                  >
                    {categoryColumns.map((column) => (
                      <option key={column} value={column}>
                        {column}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            }
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`${activeMeasure}-${activeGroup}`}
                className="chart-body"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
              >
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart
                    data={averages}
                    margin={{ top: 8, right: 16, left: 0, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="gradAverage" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#14b8a6" />
                        <stop offset="100%" stopColor="#5574e8" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e9edf5" />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      tick={AXIS_TICK}
                      tickFormatter={(value) => shorten(String(value))}
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      tick={AXIS_TICK}
                      width={48}
                      tickFormatter={(value) => formatCompact(Number(value))}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(85, 116, 232, 0.08)' }}
                      content={<ChartTooltip valueLabel="Average" />}
                    />
                    <Bar
                      dataKey="average"
                      fill="url(#gradAverage)"
                      radius={[8, 8, 0, 0]}
                      maxBarSize={64}
                      isAnimationActive={animateCharts}
                      animationDuration={900}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </motion.div>
            </AnimatePresence>
          </ChartCard>
        )}
      </StaggerGroup>
    </>
  )
}

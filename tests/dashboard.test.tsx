// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { analyseDataset } from '../src/analysis'
import { cleanTable } from '../src/data/cleaning'
import { planDashboard } from '../src/data/planner'
import { tableFromText } from '../src/data/reader'
import { DashboardPage } from '../src/pages/DashboardPage'

// ECharts needs a real canvas, which jsdom does not have.
vi.mock('../src/components/AutoCharts', () => ({ AutoCharts: () => <div>charts</div> }))
globalThis.IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver

afterEach(cleanup)

const dataset = cleanTable(tableFromText(readFileSync('demo-datasets/messy_sales.csv', 'utf8')), 'messy_sales.csv')
const plan = planDashboard(dataset)
const model = { data: dataset.rows, fileName: 'messy_sales.csv', ...analyseDataset(dataset.rows) }

describe('DashboardPage', () => {
  beforeEach(() => {
    render(<DashboardPage model={model} dataset={dataset} plan={plan} period={{}} search={{ text: '' }} />)
  })

  it('shows the file, 4 KPI cards and the charts', () => {
    expect(screen.getByText('messy_sales.csv')).toBeTruthy()
    expect(screen.getByText('320 rows × 10 columns')).toBeTruthy()
    expect(document.querySelectorAll('.kpi-card')).toHaveLength(4)
    expect(screen.getByText('charts')).toBeTruthy()
  })

  it('gives each KPI a green or red change badge', () => {
    const amount = screen.getByText('Total Amount').closest('.kpi-card') as HTMLElement
    expect(within(amount).getByText(/^₹22\.3M$/)).toBeTruthy()
    const badge = amount.querySelector('.kpi-badge') as HTMLElement
    expect(badge.className).toContain('up') // Amount rose from 2024-11 to 2024-12
    expect(badge.textContent).toBe('+71%')
    expect(within(amount).getByText('vs 2024-11 · 20 missing values')).toBeTruthy()
  })

  it('ends with a data health card from the cleaning report', () => {
    const health = screen.getByRole('region', { name: 'Data health' })
    expect(within(health).getByText('Cells fixed')).toBeTruthy()
    expect(within(health).getByText('Rows kept').nextSibling?.textContent).toBe(String(dataset.report.rowsKept))
    expect(within(health).getByText('Rows removed').nextSibling?.textContent).toBe(String(dataset.report.rowsRead - dataset.report.rowsKept))
  })
})

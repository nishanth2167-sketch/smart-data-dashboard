// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { analyseDataset } from '../src/analysis'
import { cleanTable } from '../src/data/cleaning'
import { planDashboard } from '../src/data/planner'
import { tableFromText } from '../src/data/reader'
import { DashboardPage } from '../src/pages/DashboardPage'

// ECharts needs a real canvas, which jsdom does not have.
vi.mock('../src/components/AutoCharts', () => ({ AutoCharts: ({ children }: { children: ReactNode }) => <><div>charts</div>{children}</> }))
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
    render(<DashboardPage model={model} dataset={dataset} plan={plan} period={{}} search={{ text: '' }} dates={{ min: '2024-01-01', max: '2024-12-31' }} onClearFilters={() => {}} />)
  })

  it('shows the row count, dates and completeness, 3 KPI cards and the charts', () => {
    expect(screen.getByText(/320 rows/).textContent).toContain('320 rows · Jan 2024 – Dec 2024')
    expect(screen.getByRole('button', { name: /% complete/ })).toBeTruthy()
    expect(document.querySelectorAll('.kpi-card')).toHaveLength(3)
    expect(screen.getByText('charts')).toBeTruthy()
  })

  it('names the periods each change compares', () => {
    const amount = screen.getByText('Total Amount').closest('.kpi-card') as HTMLElement
    expect(within(amount).getByText(/^₹22\.3M$/)).toBeTruthy()
    expect(amount.querySelector('.kpi-badge')?.textContent).toBe('▲ +71%')
    expect(within(amount).getByText('Dec 2024 vs Nov 2024')).toBeTruthy()
    expect(within(amount).getByText('20 missing values')).toBeTruthy()
  })
})

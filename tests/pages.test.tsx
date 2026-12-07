// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import App from '../src/App'
import { cleanTable } from '../src/data/cleaning'
import { tableFromText } from '../src/data/reader'
import { DataCleaningPage } from '../src/pages/DataCleaningPage'

// ECharts needs a real canvas, which jsdom does not have.
vi.mock('../src/components/AutoCharts', () => ({ AutoCharts: () => null }))
globalThis.IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver

afterEach(cleanup)

const csv = readFileSync('demo-datasets/messy_sales.csv', 'utf8')
const dataset = cleanTable(tableFromText(csv), 'messy_sales.csv')

describe('DataCleaningPage', () => {
  it('shows the first rows raw and cleaned, side by side in two tables', () => {
    render(<DataCleaningPage dataset={dataset} />)
    const raw = screen.getByRole('region', { name: 'Raw (as uploaded)' })
    const cleaned = screen.getByRole('region', { name: 'Cleaned' })
    expect(within(raw).getByText('14 Jun 2024')).toBeTruthy() // the file's own date format
    expect(within(raw).getByText('₹90,656')).toBeTruthy()
    expect(within(cleaned).getByText('2024-06-14')).toBeTruthy()
    expect(within(cleaned).getByText('90656')).toBeTruthy()
    expect(within(raw).queryByText('2024-06-14')).toBeNull()
  })

  it('lists every cleaning step', () => {
    render(<DataCleaningPage dataset={dataset} />)
    const steps = screen.getByRole('region', { name: 'Cleaning steps' })
    expect(steps.querySelectorAll('li')).toHaveLength(dataset.report.steps.length)
    expect(within(steps).getByText(/Unrealistic values/)).toBeTruthy()
  })
})

describe('navigation', () => {
  it('has five tabs, and Data Quality includes the summary', async () => {
    const { container } = render(<App />)
    const input = container.querySelector('input[type=file]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File([csv], 'messy_sales.csv')] } })
    await screen.findByText('messy_sales.csv')

    const nav = screen.getByRole('navigation')
    expect(within(nav).getAllByRole('button').map((b) => b.querySelector('.nav-label')?.textContent)).toEqual(
      ['Dashboard', 'Data Cleaning', 'Columns', 'Data Quality', 'Statistics'])

    fireEvent.click(within(nav).getByText('Data Quality'))
    expect(await screen.findByText('Missing values')).toBeTruthy() // from the merged summary
    fireEvent.click(within(nav).getByText('Statistics'))
    expect(await screen.findByText('Numbers')).toBeTruthy()
    expect(screen.getByText('Categories')).toBeTruthy()
  })
})

describe('top bar filters', () => {
  it('shows a period picker and search on the dashboard only', async () => {
    const { container } = render(<App />)
    expect(screen.queryByLabelText('Period')).toBeNull() // nothing before a file is loaded
    fireEvent.change(container.querySelector('input[type=file]') as HTMLInputElement, { target: { files: [new File([csv], 'messy_sales.csv')] } })
    await screen.findByText('messy_sales.csv')

    fireEvent.click(screen.getByRole('button', { name: /All time/ })) // opens the picker
    const dialog = screen.getByRole('dialog', { name: 'Choose a period' })
    expect(within(dialog).getByRole('button', { name: 'Financial' })).toBeTruthy()
    expect(within(dialog).getAllByRole('button', { name: /^FY [0-9]{2}-[0-9]{2}$/ }).length).toBeGreaterThan(0)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Calendar' }))
    expect(within(dialog).getAllByRole('button', { name: /^20[0-9]{2}$/ }).length).toBeGreaterThan(0)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Custom range' }))
    expect(screen.getByLabelText('From')).toBeTruthy()
    const column = screen.getByLabelText('Search in') as HTMLSelectElement
    expect(Array.from(column.options).map((o) => o.text)).toContain('Region')
    expect(screen.getByRole('button', { name: 'Exact' })).toBeTruthy()
    expect(screen.getByLabelText('Search rows')).toBeTruthy()

    // Clicking a search result opens the whole row, with the matching cell marked
    const box = screen.getByLabelText('Search rows')
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'north' } })
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Matching rows' })).getAllByRole('option')[0])
    const detail = screen.getByRole('complementary', { name: 'Row details' })
    expect(within(detail).getByText(/^Row [0-9]+/)).toBeTruthy()
    expect(detail.querySelectorAll('.hit').length).toBeGreaterThan(0)
    expect(within(detail).getByText('Region')).toBeTruthy()
    fireEvent.click(within(detail).getByRole('button', { name: 'Close row details' }))
    expect(screen.queryByRole('complementary', { name: 'Row details' })).toBeNull()

    fireEvent.click(within(screen.getByRole('navigation')).getByText('Columns'))
    await screen.findByText(/Type and meaning/i).catch(() => null)
    expect(screen.queryByLabelText('Search rows')).toBeNull()
  })
})

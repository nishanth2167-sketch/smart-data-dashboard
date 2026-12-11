// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import App from '../src/App'
import { cleanTable } from '../src/data/cleaning'
import { tableFromText } from '../src/data/reader'
import { analyseDataset } from '../src/analysis'
import { DataHealthPanel } from '../src/components/DataHealthPanel'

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

// jsdom has no modal dialogs.
HTMLDialogElement.prototype.showModal = function () { this.open = true }
HTMLDialogElement.prototype.close = function () {
  this.open = false
  this.dispatchEvent(new Event('close'))
}

const model = { data: dataset.rows, fileName: 'messy_sales.csv', ...analyseDataset(dataset.rows) }
const upload = async () => {
  const view = render(<App />)
  fireEvent.change(view.container.querySelector('input[type=file]') as HTMLInputElement, { target: { files: [new File([csv], 'messy_sales.csv')] } })
  await screen.findByRole('button', { name: /% complete/ })
  return view
}

describe('DataHealthPanel', () => {
  const open = (onClose = () => {}) => render(<DataHealthPanel model={model} dataset={dataset} onClose={onClose} />)

  it('shows the first rows raw and cleaned, in two tables', () => {
    open()
    const raw = screen.getByRole('region', { name: 'Raw (as uploaded)' })
    const cleaned = screen.getByRole('region', { name: 'Cleaned' })
    expect(within(raw).getByText('14 Jun 2024')).toBeTruthy() // the file's own date format
    expect(within(raw).getByText('₹90,656')).toBeTruthy()
    expect(within(cleaned).getByText('2024-06-14')).toBeTruthy()
    expect(within(cleaned).getByText('90656')).toBeTruthy()
    expect(within(raw).queryByText('2024-06-14')).toBeNull()
  })

  it('lists every cleaning step and the quality of each column', () => {
    open()
    const steps = screen.getByRole('region', { name: 'Cleaning steps' })
    expect(steps.querySelectorAll('li')).toHaveLength(dataset.report.steps.length)
    expect(within(steps).getByText(/Unrealistic values/)).toBeTruthy()
    const quality = screen.getByRole('region', { name: 'Column by column' })
    expect(quality.querySelectorAll('tbody tr')).toHaveLength(dataset.columns.length)
    expect(screen.getByText('Missing values')).toBeTruthy()
  })

  it('closes with Esc and with the close button', () => {
    const onClose = vi.fn()
    open(onClose)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    cleanup()
    open(onClose)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('keeps Tab inside the panel', () => {
    open()
    const dialog = screen.getByRole('dialog')
    const items = dialog.querySelectorAll<HTMLElement>('button, [tabindex="0"]')
    const first = items[0], last = items[items.length - 1]
    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
  })
})

describe('navigation', () => {
  it('has two pages, and the Data page has three tabs', async () => {
    await upload()
    const nav = screen.getByRole('navigation')
    expect(within(nav).getAllByRole('button').map((b) => b.querySelector('.nav-label')?.textContent)).toEqual(['Dashboard', 'Data'])

    fireEvent.click(within(nav).getByText('Data'))
    const tabs = await screen.findAllByRole('tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['Preview', 'Columns', 'Statistics'])
    expect(screen.getByRole('region', { name: /^First 50 of/ })).toBeTruthy()
    fireEvent.click(tabs[1])
    expect(screen.getAllByText(/^Basic type:/)).toHaveLength(dataset.columns.length)
    fireEvent.keyDown(tabs[1], { key: 'ArrowRight' })
    expect(screen.getByText('Numbers')).toBeTruthy()
    expect(screen.getByText('Categories')).toBeTruthy()
  })

  it('opens Data health from the completeness chip and closes it again', async () => {
    await upload()
    expect(screen.queryByRole('dialog', { name: 'Data health' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /% complete/ }))
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Data health' }), { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Data health' })).toBeNull()
  })
})

describe('top bar filters', () => {
  it('shows a period picker and search on the dashboard only', async () => {
    const { container } = render(<App />)
    expect(screen.queryByLabelText('Period')).toBeNull() // nothing before a file is loaded
    fireEvent.change(container.querySelector('input[type=file]') as HTMLInputElement, { target: { files: [new File([csv], 'messy_sales.csv')] } })
    await screen.findByRole('button', { name: /% complete/ })

    fireEvent.click(screen.getByRole('button', { name: /All time/ })) // opens the picker
    const dialog = screen.getByRole('dialog', { name: 'Choose a period' })
    expect(within(dialog).getByRole('button', { name: 'Financial' })).toBeTruthy()
    expect(within(dialog).getAllByRole('button', { name: /^FY[0-9]{2}$/ }).length).toBeGreaterThan(0)
    // Moving the start month regroups the year tabs and is kept for the session.
    const start = within(dialog).getByLabelText('Financial year starts in') as HTMLSelectElement
    expect(start.value).toBe('4')
    fireEvent.change(start, { target: { value: '1' } })
    expect(sessionStorage.getItem('fyStart')).toBe('1')
    expect(within(dialog).getAllByRole('button', { name: /^FY[0-9]{2}$/ }).map((b) => b.textContent)).toEqual(['FY24'])
    fireEvent.change(start, { target: { value: '4' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Calendar' }))
    expect(within(dialog).getAllByRole('button', { name: /^20[0-9]{2}$/ }).length).toBeGreaterThan(0)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Custom range' }))
    expect(screen.getByLabelText('From')).toBeTruthy()
    const column = screen.getByLabelText('Search in') as HTMLSelectElement
    expect(Array.from(column.options).map((o) => o.text)).toContain('Region')
    expect(screen.getByRole('button', { name: 'Exact' })).toBeTruthy()
    expect(screen.getByLabelText('Search rows')).toBeTruthy()

    fireEvent.click(within(screen.getByRole('navigation')).getByText('Data'))
    await screen.findByRole('tablist')
    expect(screen.queryByLabelText('Search rows')).toBeNull()
  })
})

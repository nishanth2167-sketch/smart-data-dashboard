// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import App from '../src/App'

// ECharts needs a real canvas, which jsdom does not have.
vi.mock('../src/components/AutoCharts', () => ({ AutoCharts: () => null }))

const csv = readFileSync('demo-datasets/messy_sales.csv', 'utf8')
const messy = () => new File([csv], 'messy_sales.csv', { type: 'text/csv' })
const drag = (file?: File) => ({ dataTransfer: { types: file ? ['Files'] : ['text/plain'], files: file ? [file] : [] } })
const overlay = () => screen.queryByText('Drop to upload')

// jsdom has no IntersectionObserver; the scroll-in animations need one.
globalThis.IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver

afterEach(cleanup)

describe('uploading', () => {
  it('starts on a welcome screen with two upload buttons and no Upload page', () => {
    render(<App />)
    expect(screen.getByText('or drop a file anywhere')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /Upload dataset/ })).toHaveLength(2) // top bar + welcome
    expect(overlay()).toBeNull()
  })

  it('shows the overlay only while a file is dragged', () => {
    render(<App />)
    fireEvent.dragEnter(document.body, drag())
    expect(overlay()).toBeNull() // dragged text is ignored
    fireEvent.dragEnter(document.body, drag(messy()))
    fireEvent.dragEnter(screen.getByRole('main'), drag(messy())) // cursor moves onto a child...
    fireEvent.dragLeave(document.body, drag(messy())) // ...and leaves the parent
    expect(overlay()).toBeTruthy() // no flicker
    fireEvent.dragLeave(screen.getByRole('main'), drag(messy())) // leaves the window
    expect(overlay()).toBeNull()
  })

  it('hides the overlay on Escape', () => {
    render(<App />)
    fireEvent.dragEnter(document.body, drag(messy()))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(overlay()).toBeNull()
  })

  it('stops the browser from opening a dragged file', () => {
    render(<App />)
    // fireEvent returns false when preventDefault was called
    expect(fireEvent.dragOver(document.body, drag(messy()))).toBe(false)
    expect(fireEvent.drop(document.body, drag(messy()))).toBe(false)
    expect(fireEvent.dragOver(document.body, drag())).toBe(true) // text drags are left alone
  })

  it('loads and cleans the first dropped file, and a second drop replaces it', async () => {
    render(<App />)
    fireEvent.dragEnter(document.body, drag(messy()))
    const two = drag(messy())
    two.dataTransfer.files.push(new File(['a,b\n1,2'], 'ignored.csv'))
    fireEvent.drop(document.body, two)
    expect(overlay()).toBeNull()
    expect(await screen.findByText('messy_sales.csv')).toBeTruthy()
    expect(await screen.findByText(/(^|[^0-9])320 rows/)).toBeTruthy() // cleaned row count
    expect(screen.queryByText('ignored.csv')).toBeNull()

    fireEvent.drop(window, drag(new File(['City,Sales\nPune,10\nDelhi,20\nPune,30'], 'new.csv')))
    expect(await screen.findByText('new.csv')).toBeTruthy()
    expect(await screen.findByText(/(^|[^0-9])3 rows/)).toBeTruthy()
    expect(screen.queryByText('messy_sales.csv')).toBeNull()
  })

  it('loads a picked file the same way, and keeps it when a bad file follows', async () => {
    const { container } = render(<App />)
    const input = container.querySelector('input[type=file]') as HTMLInputElement
    expect(input.accept).toBe('.csv,.tsv,.txt,.xlsx,.xls')
    fireEvent.change(input, { target: { files: [messy()] } })
    expect(await screen.findByText(/(^|[^0-9])320 rows/)).toBeTruthy()
    fireEvent.drop(window, drag(new File(['x'], 'photo.png')))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not load photo\.png\. Unsupported file type/)
    expect(screen.getByText('messy_sales.csv')).toBeTruthy()
  })
})

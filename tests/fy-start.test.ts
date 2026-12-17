// The financial year can start in any month; labels name it by the year it ends in.
import { afterEach, describe, expect, it } from 'vitest'
import { monthsOf, presetRange, quarterName, setFyStartMonth, yearLabel, yearsBetween } from '../src/data/periods'

afterEach(() => setFyStartMonth(4))

// This FY and last FY, counted back from a day in the data.
const thisFy = (anchor: string) => presetRange('fy', anchor)
const lastFy = (anchor: string) => {
  const start = Number(thisFy(anchor).from!.slice(0, 4))
  return presetRange('fy', anchor, start - 1)
}

describe.each([
  // start, last day of one FY, first day of the next, the FY ending on that last day
  { start: 4, lastDay: '2025-03-31', firstDay: '2025-04-01', fy: 'FY25', next: 'FY26', from: '2024-04-01' },
  { start: 7, lastDay: '2025-06-30', firstDay: '2025-07-01', fy: 'FY25', next: 'FY26', from: '2024-07-01' },
  { start: 10, lastDay: '2025-09-30', firstDay: '2025-10-01', fy: 'FY25', next: 'FY26', from: '2024-10-01' },
  { start: 1, lastDay: '2024-12-31', firstDay: '2025-01-01', fy: 'FY24', next: 'FY25', from: '2024-01-01' },
])('a financial year starting in month $start', ({ start, lastDay, firstDay, fy, next, from }) => {
  it('puts the boundary days in the right year (This FY, Last FY)', () => {
    setFyStartMonth(start)
    expect(thisFy(lastDay)).toEqual({ from, to: lastDay })
    expect(thisFy(firstDay).from).toBe(firstDay)
    expect(lastFy(firstDay)).toEqual({ from, to: lastDay })
  })

  it('names quarters and years by the year the FY ends in', () => {
    setFyStartMonth(start)
    expect(quarterName(from)).toBe(`Q1 ${fy}`)
    expect(quarterName(lastDay)).toBe(`Q4 ${fy}`)
    expect(quarterName(firstDay)).toBe(`Q1 ${next}`)
    expect(yearLabel(Number(from.slice(0, 4)), 'fy')).toBe(fy)
  })

  it('lists the twelve months of a year tab from the start month', () => {
    setFyStartMonth(start)
    const months = monthsOf(Number(from.slice(0, 4)), 'fy')
    expect(months[0]).toBe(from.slice(0, 7))
    expect(months[11]).toBe(lastDay.slice(0, 7))
    expect(yearsBetween(from, lastDay, 'fy')).toEqual([Number(from.slice(0, 4))])
  })
})

describe('a January start', () => {
  it('makes the financial year the calendar year', () => {
    setFyStartMonth(1)
    expect(presetRange('fy', '2025-06-14')).toEqual(presetRange('year', '2025-06-14'))
    expect(monthsOf(2025, 'fy')).toEqual(monthsOf(2025, 'year'))
  })

  it('ignores a month that does not exist', () => {
    setFyStartMonth(13)
    expect(monthsOf(2025, 'fy')[0]).toBe('2025-04')
  })
})

// Rare misspellings of a common category label are merged into it; real labels never are.
import { describe, expect, it } from 'vitest'
import { cleanTable } from '../src/data/cleaning'

// A column with each label repeated `n` times, plus a number column so the file looks real.
const clean = (counts: [string, number][]) => {
  const rows = counts.flatMap(([label, n]) => Array.from({ length: n }, (_, i) => [label, 10 + i]))
  return cleanTable({ matrix: [['Label', 'Amount'], ...rows] }, 'typos.csv')
}
const labels = (counts: [string, number][]) => new Set(clean(counts).rows.map((r) => r.Label))

describe('typo merging in category columns', () => {
  const regions: [string, number][] = [['North', 100], ['South', 100], ['East', 100], ['West', 100], ['Nroth', 1], ['Soth', 1], ['Wset', 1]]

  it('merges Nroth, Soth and Wset and says so in the report', () => {
    const data = clean(regions)
    expect(new Set(data.rows.map((r) => r.Label))).toEqual(new Set(['North', 'South', 'East', 'West']))
    const step = data.report.steps.find((s) => s.column === 'Label' && s.title.includes('spellings fixed'))
    expect(step?.title).toBe('Label: 3 spellings fixed (Nroth, Soth, Wset)')
    expect(step?.count).toBe(3)
  })

  it('never merges East and West, and leaves a spelling that matches both alone', () => {
    expect(labels([['East', 100], ['West', 100], ['Eest', 1]])).toEqual(new Set(['East', 'West', 'Eest']))
  })

  it('never merges two short codes', () => {
    expect(labels([['NY', 200], ['NJ', 1]])).toEqual(new Set(['NY', 'NJ']))
  })

  it('keeps near-duplicates that are both common', () => {
    expect(labels([['Mango', 300], ['Manga', 10]])).toEqual(new Set(['Mango', 'Manga']))
    expect(labels([['Bold', 150], ['Gold', 150]])).toEqual(new Set(['Bold', 'Gold']))
  })

  it('allows two edits for long labels', () => {
    expect(labels([['Electronics', 200], ['Electornisc', 1]])).toEqual(new Set(['Electronics']))
  })
})

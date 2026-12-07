export type PageId =
  | 'dashboard'
  | 'data-cleaning'
  | 'columns'
  | 'data-quality'
  | 'statistics'

export type PageInfo = {
  id: PageId
  label: string
  icon: string
  description: string
}

// The five pages, in sidebar order.
export const PAGES: PageInfo[] = [
  { id: 'dashboard', label: 'Dashboard', icon: '⌂', description: 'Key numbers and charts' },
  { id: 'data-cleaning', label: 'Data Cleaning', icon: '✦', description: 'What was fixed, raw vs cleaned' },
  { id: 'columns', label: 'Columns', icon: '▦', description: 'Type and meaning of each column' },
  { id: 'data-quality', label: 'Data Quality', icon: '✓', description: 'Completeness, missing and unique values' },
  { id: 'statistics', label: 'Statistics', icon: '∑', description: 'Averages, ranges and common values' },
]

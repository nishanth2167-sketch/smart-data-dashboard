import type { IconName } from './components/Icon'

export type PageId =
  | 'dashboard'
  | 'data-cleaning'
  | 'columns'
  | 'data-quality'
  | 'statistics'

export type PageInfo = {
  id: PageId
  label: string
  icon: IconName
  description: string
}

// The five pages, in sidebar order.
export const PAGES: PageInfo[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', description: 'Key numbers and charts' },
  { id: 'data-cleaning', label: 'Data Cleaning', icon: 'clean', description: 'What was fixed, raw vs cleaned' },
  { id: 'columns', label: 'Columns', icon: 'columns', description: 'Type and meaning of each column' },
  { id: 'data-quality', label: 'Data Quality', icon: 'quality', description: 'Completeness, missing and unique values' },
  { id: 'statistics', label: 'Statistics', icon: 'statistics', description: 'Averages, ranges and common values' },
]

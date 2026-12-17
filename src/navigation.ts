import type { IconName } from './components/Icon'

export type PageId = 'dashboard' | 'data'

export type PageInfo = {
  id: PageId
  label: string
  icon: IconName
  description: string
}

// The two pages, in sidebar order.
export const PAGES: PageInfo[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', description: 'Key numbers and charts' },
  { id: 'data', label: 'Data', icon: 'columns', description: 'Rows, columns and statistics' },
]

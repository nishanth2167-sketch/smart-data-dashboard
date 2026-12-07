export type PageId =
  | 'dashboard'
  | 'column-analysis'
  | 'dataset-summary'
  | 'numeric-statistics'
  | 'data-quality'
  | 'category-breakdown'
  | 'dataset-preview'

export type PageInfo = {
  id: PageId
  label: string
  icon: string
  description: string
}

// The seven pages, in sidebar order.
export const PAGES: PageInfo[] = [
  { id: 'dashboard', label: 'Dashboard', icon: '⌂', description: 'Key numbers and charts' },
  { id: 'column-analysis', label: 'Column analysis', icon: '▦', description: 'Type and meaning of each column' },
  { id: 'dataset-summary', label: 'Dataset summary', icon: '◉', description: 'Size, completeness and a quick health check' },
  { id: 'numeric-statistics', label: 'Numeric statistics', icon: '∑', description: 'Average, range and totals' },
  { id: 'data-quality', label: 'Data quality', icon: '✓', description: 'Missing and unique values per column' },
  { id: 'category-breakdown', label: 'Category breakdown', icon: '▤', description: 'How often each value appears' },
  { id: 'dataset-preview', label: 'Dataset preview', icon: '▧', description: 'Browse the first rows' },
]

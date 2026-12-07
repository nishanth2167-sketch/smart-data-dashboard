import { PageHeader } from '../components/PageHeader'
import type { DashboardModel } from '../analysis'
import { CategoryBreakdownPage } from './CategoryBreakdownPage'
import { NumericStatisticsPage } from './NumericStatisticsPage'

// Numbers first, then how often each category value appears. Either part is left out
// when the data has no such columns.
export function StatisticsPage({ model }: { model: DashboardModel }) {
  return (
    <>
      <PageHeader title="Statistics" subtitle="Averages and ranges for numbers, and the most common values for categories." />
      {model.numericProfiles.length > 0 && <NumericStatisticsPage model={model} />}
      {model.categoryProfiles.length > 0 && <CategoryBreakdownPage model={model} />}
    </>
  )
}

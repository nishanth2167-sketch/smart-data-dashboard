import { AutoCharts } from '../components/AutoCharts'
import { PageHeader } from '../components/PageHeader'
import type { CleanedDataset } from '../data/cleaning'
import type { DashboardPlan } from '../data/planner'

export function VisualizationsPage({ dataset, plan }: { dataset: CleanedDataset; plan: DashboardPlan }) {
  return (
    <>
      <PageHeader
        title="Visualizations"
        subtitle="Charts chosen automatically for your data. Use the filters to narrow every chart at once."
      />

      <AutoCharts dataset={dataset} plan={plan} />
    </>
  )
}

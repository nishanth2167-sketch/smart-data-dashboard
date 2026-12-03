import { ChartsSection } from '../components/ChartsSection'
import { PageHeader } from '../components/PageHeader'
import type { DashboardModel } from '../analysis'

export function VisualizationsPage({ model }: { model: DashboardModel }) {
  return (
    <>
      <PageHeader
        title="Visualizations"
        subtitle="Interactive charts built automatically from your data. Hover for details."
      />

      <ChartsSection data={model.data} profiles={model.profiles} />
    </>
  )
}

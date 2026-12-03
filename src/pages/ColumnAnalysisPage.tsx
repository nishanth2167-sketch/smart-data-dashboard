import { PageHeader } from '../components/PageHeader'
import { StaggerGroup, StaggerItem } from '../components/Reveal'
import type { DashboardModel } from '../analysis'

export function ColumnAnalysisPage({ model }: { model: DashboardModel }) {
  return (
    <>
      <PageHeader
        title="Column analysis"
        subtitle="Understanding the type and meaning of your data."
      />

      <StaggerGroup className="overview-grid">
        {model.columnTypes.map((column) => (
          <StaggerItem className="overview-card" key={column.name}>
            <span>{column.name}</span>
            <strong>{column.semanticType}</strong>
            <small>Basic type: {column.basicType}</small>
          </StaggerItem>
        ))}
      </StaggerGroup>
    </>
  )
}

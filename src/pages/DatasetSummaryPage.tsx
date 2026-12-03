import { AnimatedNumber } from '../components/AnimatedNumber'
import { CompletenessRing } from '../components/CompletenessRing'
import { PageHeader } from '../components/PageHeader'
import { StaggerGroup, StaggerItem } from '../components/Reveal'
import type { DashboardModel } from '../analysis'

export function DatasetSummaryPage({ model }: { model: DashboardModel }) {
  const { summary } = model

  return (
    <>
      <PageHeader
        title="Dataset summary"
        subtitle="A quick health check of your uploaded data."
      />

      <StaggerGroup className="summary-grid summary-grid-3">
        <StaggerItem className="stat-card accent-blue">
          <span className="stat-label">Total rows</span>
          <strong>
            <AnimatedNumber value={summary.totalRecords} />
          </strong>
        </StaggerItem>

        <StaggerItem className="stat-card accent-blue">
          <span className="stat-label">Total columns</span>
          <strong>
            <AnimatedNumber value={summary.totalColumns} />
          </strong>
        </StaggerItem>

        <StaggerItem className="stat-card accent-purple">
          <span className="stat-label">Numeric columns</span>
          <strong>
            <AnimatedNumber value={summary.numericColumns} />
          </strong>
        </StaggerItem>

        <StaggerItem className="stat-card accent-purple">
          <span className="stat-label">Categorical columns</span>
          <strong>
            <AnimatedNumber value={summary.categoricalColumns} />
          </strong>
        </StaggerItem>

        <StaggerItem
          className={`stat-card accent-${
            summary.missingCells === 0 ? 'green' : 'orange'
          }`}
        >
          <span className="stat-label">Missing values</span>
          <strong>
            <AnimatedNumber value={summary.missingCells} />
          </strong>
        </StaggerItem>

        <StaggerItem className="stat-card ring-card">
          <CompletenessRing percent={summary.completeness} />
          <div>
            <span className="stat-label">Completeness</span>
            <strong>
              <AnimatedNumber
                value={summary.completeness}
                decimals={1}
                suffix="%"
              />
            </strong>
          </div>
        </StaggerItem>
      </StaggerGroup>
    </>
  )
}

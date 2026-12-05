import { AnimatedNumber } from '../components/AnimatedNumber'
import { CompletenessRing } from '../components/CompletenessRing'
import { StaggerGroup, StaggerItem } from '../components/Reveal'
import type { DashboardModel } from '../analysis'
import { PAGES, type PageId } from '../navigation'
import { countCharts } from '../profiling'

type OverviewPageProps = {
  model: DashboardModel
  availability: Record<PageId, boolean>
  onNavigate: (page: PageId) => void
}

export function OverviewPage({
  model,
  availability,
  onNavigate,
}: OverviewPageProps) {
  const { data, fileName, columns, summary } = model
  const hasData = data.length > 0
  const chartCount = countCharts(model.profiles)

  // Every page except Overview gets a quick-link card
  const quickLinks = PAGES.filter((page) => page.id !== 'overview')

  return (
    <>
      <section className="overview">
        <h2>Dashboard overview</h2>

        <StaggerGroup className="overview-grid">
          <StaggerItem className="overview-card">
            <span>Total rows</span>
            <strong>
              {hasData ? <AnimatedNumber value={data.length} /> : '--'}
            </strong>
          </StaggerItem>

          <StaggerItem className="overview-card">
            <span>Total columns</span>
            <strong>
              {columns.length ? <AnimatedNumber value={columns.length} /> : '--'}
            </strong>
          </StaggerItem>

          <StaggerItem className="overview-card">
            <span>Charts generated</span>
            <strong>
              {chartCount > 0 ? <AnimatedNumber value={chartCount} /> : '--'}
            </strong>
          </StaggerItem>
        </StaggerGroup>
      </section>

      {hasData && (
        <section className="dataset-card">
          <div className="dataset-card-info">
            <span className="stat-label">Current dataset</span>
            <h3>{fileName}</h3>
            <p>
              {data.length} rows × {columns.length} columns ·{' '}
              {summary.numericColumns} numeric · {summary.categoricalColumns}{' '}
              categorical
            </p>
          </div>

          <div className="dataset-card-ring">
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
          </div>
        </section>
      )}

      {hasData && (
        <section className="profile-section">
          <h2>Explore your data</h2>
          <p className="section-subtitle">Jump straight to any part of the analysis.</p>

          <StaggerGroup className="quick-grid">
            {quickLinks.map((page) => (
              <StaggerItem className="quick-item" key={page.id}>
                <button
                  type="button"
                  className="quick-card"
                  disabled={!availability[page.id]}
                  onClick={() => onNavigate(page.id)}
                >
                  <span className="quick-icon" aria-hidden="true">{page.icon}</span>
                  <span className="quick-text">
                    <strong>{page.label}</strong>
                    <small>{page.description}</small>
                  </span>
                </button>
              </StaggerItem>
            ))}
          </StaggerGroup>
        </section>
      )}

    </>
  )
}

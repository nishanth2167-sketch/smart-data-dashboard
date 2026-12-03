import { AnimatedNumber } from '../components/AnimatedNumber'
import { CompletenessRing } from '../components/CompletenessRing'
import { StaggerGroup, StaggerItem } from '../components/Reveal'
import type { DashboardModel } from '../analysis'
import { PAGES, type PageId } from '../navigation'
import { countCharts } from '../profiling'

type OverviewPageProps = {
  model: DashboardModel
  isLoading: boolean
  availability: Record<PageId, boolean>
  onNavigate: (page: PageId) => void
}

export function OverviewPage({
  model,
  isLoading,
  availability,
  onNavigate,
}: OverviewPageProps) {
  const { data, fileName, columns, summary } = model
  const hasData = data.length > 0
  const chartCount = countCharts(model.profiles)

  // Every page except Overview and Upload gets a quick-link card
  const quickLinks = PAGES.filter(
    (page) => page.id !== 'overview' && page.id !== 'upload'
  )

  return (
    <>
      <section className="welcome">
        <h1>Turn your data into insights.</h1>
        <p>Upload a dataset and let your data tell its story.</p>
      </section>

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

      {!hasData && !isLoading && (
        <section className="empty-state">
          <h2>How DataFlow works</h2>
          <p className="section-subtitle">
            Three steps from a raw file to a clear picture.
          </p>

          <StaggerGroup className="steps-grid">
            <StaggerItem className="step-card">
              <span className="step-number">1</span>
              <h3>Upload</h3>
              <p>Drop in a CSV or Excel file. It is read in your browser.</p>
            </StaggerItem>

            <StaggerItem className="step-card">
              <span className="step-number">2</span>
              <h3>Understand</h3>
              <p>DataFlow detects column types and checks data quality.</p>
            </StaggerItem>

            <StaggerItem className="step-card">
              <span className="step-number">3</span>
              <h3>Explore</h3>
              <p>See statistics and interactive charts straight away.</p>
            </StaggerItem>
          </StaggerGroup>

          <button
            type="button"
            className="btn-primary cta"
            onClick={() => onNavigate('upload')}
          >
            Upload a dataset →
          </button>
        </section>
      )}
    </>
  )
}

import { motion } from 'motion/react'
import { AnimatedNumber } from '../components/AnimatedNumber'
import { PageHeader } from '../components/PageHeader'
import { StaggerGroup, StaggerItem } from '../components/Reveal'
import type { DashboardModel } from '../analysis'
import { formatNumber } from '../profiling'

export function NumericStatisticsPage({ model }: { model: DashboardModel }) {
  return (
    <>
      <PageHeader
        title="Numeric statistics"
        subtitle="Average, range and total for every numeric column."
      />

      <StaggerGroup className="numeric-grid">
        {model.numericProfiles.map((profile) => {
          const stats = profile.numeric!
          const span = stats.max - stats.min
          const averagePosition =
            span === 0 ? 50 : ((stats.average - stats.min) / span) * 100

          return (
            <StaggerItem className="numeric-card" key={profile.name}>
              <div className="numeric-header">
                <h3>{profile.name}</h3>
                <span className="badge">{profile.semanticType}</span>
              </div>

              <div className="numeric-average">
                <span>Average</span>
                <strong>
                  <AnimatedNumber value={stats.average} />
                </strong>
              </div>

              <div className="range">
                <div className="range-track">
                  <motion.div
                    className="range-marker"
                    initial={{ left: '0%' }}
                    whileInView={{ left: `${averagePosition}%` }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.9, delay: 0.3, ease: 'easeOut' }}
                  />
                </div>
                <div className="range-labels">
                  <span>Min {formatNumber(stats.min)}</span>
                  <span>Max {formatNumber(stats.max)}</span>
                </div>
              </div>

              <div className="numeric-footer">
                <div>
                  <span>Sum</span>
                  <strong>{formatNumber(stats.sum)}</strong>
                </div>
                <div>
                  <span>Count</span>
                  <strong>{formatNumber(stats.count)}</strong>
                </div>
              </div>
            </StaggerItem>
          )
        })}
      </StaggerGroup>
    </>
  )
}

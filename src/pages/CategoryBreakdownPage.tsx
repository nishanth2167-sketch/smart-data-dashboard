import { motion } from 'motion/react'
import { PageHeader } from '../components/PageHeader'
import { StaggerGroup, StaggerItem } from '../components/Reveal'
import type { DashboardModel } from '../analysis'

export function CategoryBreakdownPage({ model }: { model: DashboardModel }) {
  return (
    <>
      <PageHeader
        title="Category breakdown"
        subtitle="How often each value appears (top 5 per column)."
      />

      <StaggerGroup className="numeric-grid">
        {model.categoryProfiles.map((profile) => (
          <StaggerItem className="numeric-card" key={profile.name}>
            <div className="numeric-header">
              <h3>{profile.name}</h3>
              <span className="badge">{profile.unique} unique</span>
            </div>

            <div className="freq-list">
              {profile.topValues.map((item) => (
                <div className="freq-row" key={item.label}>
                  <div className="freq-top">
                    <span>{item.label}</span>
                    <span>
                      {item.count} · {item.percent.toFixed(0)}%
                    </span>
                  </div>
                  <div className="freq-track">
                    <motion.div
                      className="freq-fill"
                      initial={{ width: 0 }}
                      whileInView={{ width: `${item.percent}%` }}
                      viewport={{ once: true }}
                      transition={{ duration: 0.8, ease: 'easeOut' }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </StaggerItem>
        ))}
      </StaggerGroup>
    </>
  )
}

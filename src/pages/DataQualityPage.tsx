import { motion } from 'motion/react'
import { PageHeader, SectionHeader } from '../components/PageHeader'
import type { DashboardModel } from '../analysis'
import { completenessLevel, formatNumber } from '../profiling'
import { DatasetSummaryPage } from './DatasetSummaryPage'

export function DataQualityPage({ model }: { model: DashboardModel }) {
  return (
    <>
      <PageHeader
        title="Data quality"
        subtitle="How complete the data is, overall and column by column."
      />

      <DatasetSummaryPage model={model} />

      <SectionHeader title="Column by column" subtitle="Filled cells, missing cells and unique values." />

      <section className="data-preview">
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Column</th>
                <th>Completeness</th>
                <th>Filled</th>
                <th>Missing</th>
                <th>Unique</th>
              </tr>
            </thead>

            <tbody>
              {model.profiles.map((profile) => (
                <tr key={profile.name}>
                  <td>
                    <strong>{profile.name}</strong>
                  </td>
                  <td>
                    <div className="meter">
                      <div className="meter-track">
                        <motion.div
                          className={`meter-fill meter-${completenessLevel(
                            profile.completeness
                          )}`}
                          initial={{ width: 0 }}
                          whileInView={{ width: `${profile.completeness}%` }}
                          viewport={{ once: true }}
                          transition={{ duration: 0.8, ease: 'easeOut' }}
                        />
                      </div>
                      <span>{profile.completeness.toFixed(0)}%</span>
                    </div>
                  </td>
                  <td>{formatNumber(profile.filled)}</td>
                  <td className={profile.missing > 0 ? 'cell-warn' : ''}>
                    {formatNumber(profile.missing)}
                  </td>
                  <td>{formatNumber(profile.unique)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

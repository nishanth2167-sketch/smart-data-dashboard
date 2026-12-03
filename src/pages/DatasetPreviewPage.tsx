import { PageHeader } from '../components/PageHeader'
import type { DashboardModel } from '../analysis'

export function DatasetPreviewPage({ model }: { model: DashboardModel }) {
  const { data, columns } = model

  return (
    <>
      <PageHeader
        title="Dataset preview"
        subtitle="Showing the first 10 rows of your uploaded data."
      />

      <section className="data-preview">
        <div className="table-container">
          <table>
            <thead>
              <tr>
                {columns.map((column) => (
                  <th key={column}>{column}</th>
                ))}
              </tr>
            </thead>

            <tbody>
              {data.slice(0, 10).map((row, index) => (
                <tr key={index}>
                  {columns.map((column) => (
                    <td key={column}>{String(row[column] ?? '')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

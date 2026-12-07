// A simple table with a heading, for showing rows of the file.
export function PreviewTable({ title, header, rows }: { title: string; header: string[]; rows: string[][] }) {
  return (
    <section className="data-preview" aria-label={title}>
      <h3>{title}</h3>
      {/* Focusable, so a wide table can be scrolled with the keyboard. */}
      <div className="table-container" tabIndex={0}>
        <table>
          <thead>
            <tr>{header.map((h, i) => <th key={i}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>{header.map((_, c) => <td key={c}>{row[c] ?? ''}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

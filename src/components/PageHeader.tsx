// A heading for one part of a page, below the page title.
export function SectionHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="section-header">
      <h2>{title}</h2>
      {subtitle && <p>{subtitle}</p>}
    </header>
  )
}

// The title block at the top of every page.
export function PageHeader({
  title,
  subtitle,
}: {
  title: string
  subtitle: string
}) {
  return (
    <header className="page-header">
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </header>
  )
}

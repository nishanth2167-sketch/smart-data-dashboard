type EmptyStateProps = {
  title: string
  message: string
  actionLabel?: string
  onAction?: () => void
}

// Friendly card shown when a page has nothing to display yet.
export function EmptyState({
  title,
  message,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  return (
    <div className="empty-card">
      <span className="empty-icon" aria-hidden="true">◌</span>
      <h3>{title}</h3>
      <p>{message}</p>

      {actionLabel && onAction && (
        <button type="button" className="btn-primary" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  )
}

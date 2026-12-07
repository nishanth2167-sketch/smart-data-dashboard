import { motion } from 'motion/react'
import { Icon } from './Icon'
import type { PageId, PageInfo } from '../navigation'

type SidebarProps = {
  pages: PageInfo[]
  activePage: PageId
  availability: Record<PageId, boolean>
  hasData: boolean
  collapsed: boolean
  onToggleCollapse: () => void
  onNavigate: (page: PageId) => void
}

export function Sidebar({
  pages,
  activePage,
  availability,
  hasData,
  collapsed,
  onToggleCollapse,
  onNavigate,
}: SidebarProps) {
  return (
    <aside className="sidebar" aria-label="Dashboard navigation">
      <div className="sidebar-heading">
        <span className="sidebar-eyebrow">Workspace</span>
        <button
          className="sidebar-collapse"
          type="button"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={onToggleCollapse}
        >
          <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} />
        </button>
      </div>

      <nav className="sidebar-nav">
        {pages.map((page) => {
          const isActive = activePage === page.id
          const isAvailable = availability[page.id]

          return (
            <button
              key={page.id}
              type="button"
              className={`nav-link${isActive ? ' active' : ''}`}
              onClick={() => onNavigate(page.id)}
              disabled={!isAvailable}
              title={
                !isAvailable
                  ? hasData
                    ? 'Not available for this dataset'
                    : 'Upload a dataset to unlock this page'
                  : collapsed
                    ? page.label
                    : undefined
              }
              aria-current={isActive ? 'page' : undefined}
            >
              {/* These two shapes glide from tab to tab (shared layoutId) */}
              {isActive && (
                <motion.span
                  layoutId="nav-active-bg"
                  className="nav-active-bg"
                  transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                />
              )}

              <span className="nav-icon" aria-hidden="true"><Icon name={page.icon} /></span>
              <span className="nav-label">{page.label}</span>

              {isActive && (
                <motion.span
                  layoutId="nav-indicator"
                  className="nav-indicator"
                  transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                />
              )}
            </button>
          )
        })}
      </nav>

      <div className="sidebar-footer">
        <span className="sidebar-status-dot" />
        <span className="nav-label">
          {hasData ? 'Dataset loaded' : 'Ready for a dataset'}
        </span>
      </div>
    </aside>
  )
}

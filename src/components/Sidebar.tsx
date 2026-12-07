import { motion } from 'motion/react'
import { Icon } from './Icon'
import type { PageId, PageInfo } from '../navigation'

type SidebarProps = {
  pages: PageInfo[]
  activePage: PageId
  availability: Record<PageId, boolean>
  onNavigate: (page: PageId) => void
}

// The brand and the pages.
export function Sidebar({ pages, activePage, availability, onNavigate }: SidebarProps) {
  return (
    <aside className="sidebar" aria-label="Dashboard navigation">
      <p className="brand"><span className="brand-mark" aria-hidden="true">D</span>Dataflow</p>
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
              title={isAvailable ? undefined : 'Upload a dataset to unlock this page'}
              aria-current={isActive ? 'page' : undefined}
            >
              {/* This highlight glides from item to item (shared layoutId) */}
              {isActive && (
                <motion.span
                  layoutId="nav-active-bg"
                  className="nav-active-bg"
                  transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                />
              )}
              <span className="nav-icon" aria-hidden="true"><Icon name={page.icon} /></span>
              <span className="nav-label">{page.label}</span>
            </button>
          )
        })}
      </nav>
    </aside>
  )
}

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
      <p className="brand">
        {/* Same drawing as public/favicon.svg: change both together */}
        <svg className="brand-mark" width="28" height="28" viewBox="0 0 28 28" role="img" aria-label="DataFlow">
          <rect width="28" height="28" rx="8" fill="#3b5bdb" />
          <path d="M5.5 5.5v17h18" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M8 19l3.5-6 3 2.5 3-6 2.5 2L22 7.5" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="22" cy="7.5" r="2.25" fill="#ffa552" />
        </svg>
        <span>Data<span className="brand-flow">flow</span></span>
      </p>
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
                  transition={{ duration: 0.16, ease: 'easeOut' }}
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

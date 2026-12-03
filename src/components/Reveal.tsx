import type { ReactNode } from 'react'
import { motion, type Variants } from 'motion/react'

// Shared animation "recipes". Kept small and gentle on purpose:
// a short fade plus a slight upward movement.
const rise: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.4, ease: 'easeOut' },
  },
}

const stagger: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06 } },
}

type RevealProps = {
  children: ReactNode
  className?: string
  id?: string
}

// A section that fades and rises in as it scrolls into view.
export function Reveal({ children, className, id }: RevealProps) {
  return (
    <motion.section
      id={id}
      className={className}
      variants={rise}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, amount: 0.15 }}
    >
      {children}
    </motion.section>
  )
}

// A group whose children (StaggerItem) appear one after another.
export function StaggerGroup({ children, className }: RevealProps) {
  return (
    <motion.div
      className={className}
      variants={stagger}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, amount: 0.15 }}
    >
      {children}
    </motion.div>
  )
}

// One card inside a StaggerGroup. It also lifts slightly on hover.
export function StaggerItem({ children, className }: RevealProps) {
  return (
    <motion.div
      className={className}
      variants={rise}
      whileHover={{ y: -3, transition: { duration: 0.2 } }}
    >
      {children}
    </motion.div>
  )
}

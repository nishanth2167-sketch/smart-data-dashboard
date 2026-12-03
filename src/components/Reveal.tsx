
import type { ReactNode } from 'react'
import { motion, type Variants } from 'motion/react'

const rise: Variants = {
  hidden: { opacity: 0, y: 24 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: 'easeOut' },
  },
}

const stagger: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.08 } },
}

type RevealProps = {
  children: ReactNode
  className?: string
  id?: string
}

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

export function StaggerItem({ children, className }: RevealProps) {
  return (
    <motion.div
      className={className}
      variants={rise}
      whileHover={{ y: -4, transition: { duration: 0.2 } }}
    >
      {children}
    </motion.div>
  )
}

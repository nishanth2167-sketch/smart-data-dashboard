import { motion } from 'motion/react'
import { completenessLevel } from '../profiling'

// A circular progress ring (pure SVG) that fills up smoothly.
export function CompletenessRing({ percent }: { percent: number }) {
  const radius = 34
  const circumference = 2 * Math.PI * radius
  const offset = circumference - (percent / 100) * circumference

  return (
    <svg
      className={`ring ring-${completenessLevel(percent)}`}
      width="84"
      height="84"
      viewBox="0 0 84 84"
      role="img"
      aria-label={`Completeness ${percent.toFixed(1)} percent`}
    >
      <g transform="rotate(-90 42 42)">
        <circle className="ring-track" cx="42" cy="42" r={radius} />
        <motion.circle
          className="ring-value"
          cx="42"
          cy="42"
          r={radius}
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 1.1, ease: 'easeOut' }}
        />
      </g>
    </svg>
  )
}

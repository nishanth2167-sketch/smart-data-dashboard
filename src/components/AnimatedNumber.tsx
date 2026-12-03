import { useEffect } from 'react'
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from 'motion/react'

type AnimatedNumberProps = {
  value: number
  suffix?: string
  decimals?: number
}

// Counts up from 0 (or from the previous value) to `value`.
export function AnimatedNumber({
  value,
  suffix = '',
  decimals,
}: AnimatedNumberProps) {
  const reduceMotion = useReducedMotion()
  const maxDigits = decimals ?? (Number.isInteger(value) ? 0 : 2)

  const motionValue = useMotionValue(reduceMotion ? value : 0)

  const text = useTransform(
    motionValue,
    (latest) =>
      latest.toLocaleString('en-US', {
        minimumFractionDigits: decimals ?? 0,
        maximumFractionDigits: maxDigits,
      }) + suffix
  )

  useEffect(() => {
    if (reduceMotion) {
      motionValue.set(value)
      return
    }

    const controls = animate(motionValue, value, {
      duration: 1,
      ease: 'easeOut',
    })

    return () => controls.stop()
  }, [value, reduceMotion, motionValue])

  return <motion.span>{text}</motion.span>
}

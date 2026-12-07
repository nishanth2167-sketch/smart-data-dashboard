// One small set of line icons (16px, 1.5 stroke) so every icon looks the same.
// They take the colour of the surrounding text through currentColor.

const PATHS = {
  dashboard: 'M2.5 2.5h4.5v5.5H2.5z M9 2.5h4.5v3H9z M9 7.5h4.5v6H9z M2.5 10h4.5v3.5H2.5z',
  clean: 'M8 2l1.3 3.2L12.5 6.5 9.3 7.8 8 11 6.7 7.8 3.5 6.5l3.2-1.3z M12.5 10.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z',
  columns: 'M2.5 3h11v10h-11z M6.2 3v10 M9.8 3v10',
  quality: 'M8 1.8l5 1.8v4c0 3-2.1 5.2-5 6.4-2.9-1.2-5-3.4-5-6.4v-4z M5.8 8l1.6 1.6 3-3',
  statistics: 'M2.5 13.5h11 M4.5 13.5V8 M8 13.5V3.5 M11.5 13.5V6',
  upload: 'M8 10.5V2.5 M4.8 5.5L8 2.3l3.2 3.2 M2.5 9.5v2.3c0 .9.7 1.7 1.7 1.7h7.6c1 0 1.7-.8 1.7-1.7V9.5',
  search: 'M7 12a5 5 0 100-10 5 5 0 000 10z M10.8 10.8L14 14',
  close: 'M4 4l8 8 M12 4l-8 8',
  calendar: 'M2.5 4h11v9.5h-11z M2.5 7h11 M5.5 2.5v3 M10.5 2.5v3',
  chevronDown: 'M3.5 6L8 10.5 12.5 6',
  chevronLeft: 'M10 3.5L5.5 8l4.5 4.5',
  chevronRight: 'M6 3.5L10.5 8 6 12.5',
  check: 'M3.5 8.5l3 3 6-7',
  info: 'M8 7.2v4 M8 4.8v.1 M8 2a6 6 0 100 12A6 6 0 008 2z',
  warning: 'M8 6v3.2 M8 11.4v.1 M8 2.2l6 10.6H2z',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}

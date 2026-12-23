/*
  Writes src/ui/icons.tsx, moreIcons.tsx and RepeatIcon.tsx from Phosphor (phosphoricons.com, MIT).
  The React package ships six weights of every icon it's asked for; this keeps the one shape each place uses.
  Run it after changing the list: node build/icons.mjs
*/
import { readFileSync, writeFileSync } from 'node:fs'

// Regular for icons shown at full size, bold for the ones that are mostly shown small.
const ICONS = {
  ChevronLeft: 'caret-left-bold', ChevronRight: 'caret-right-bold', Menu: 'list', Palette: 'palette', Lock: 'lock-simple-bold', Check: 'check-bold',
  Pin: 'map-pin', Video: 'video-camera', Pencil: 'pencil-simple', Copy: 'copy', Trash: 'trash', Plus: 'plus-bold', More: 'dots-three-bold', Close: 'x-bold',
  Download: 'download-simple', Clock: 'clock', Calendar: 'calendar-blank', Notes: 'text-align-left', Link: 'link', Search: 'magnifying-glass',
  Command: 'command', Bell: 'bell', Globe: 'globe', DayTab: 'calendar-dot', DaysTab: 'columns', MonthTab: 'calendar-dots', AgendaTab: 'list-dashes',
}
const LATER = ['Clock', 'Notes', 'Globe', 'Download', 'Calendar']
const shape = (name) => {
  const weight = name.endsWith('-bold') ? 'bold' : 'regular'
  return readFileSync(`node_modules/@phosphor-icons/core/assets/${weight}/${name}.svg`, 'utf8').match(/ d="([^"]+)"/)[1]
    // A tenth of a unit is a hundredth of a pixel at these sizes, and a good few bytes less.
    .replace(/\.(\d)(\d+)/g, (_, a, b) => `.${b[0] >= '5' && a < '9' ? +a + 1 : a}`)
}
const size = (name) => (name.endsWith('-bold') ? 16 : 18)

writeFileSync('src/ui/RepeatIcon.tsx', `/* Phosphor's "repeat" (MIT). On its own because the time grid uses it, and other projects install the grid without the rest of the icons. */
import type { SVGProps } from 'react'

export const Repeat = (p: SVGProps<SVGSVGElement>) => (
  <svg width={16} height={16} viewBox="0 0 256 256" fill="currentColor" aria-hidden {...p}>
    <path d="${shape('repeat-bold')}" />
  </svg>
)
`)
const head = `/* Phosphor icons (phosphoricons.com, MIT). Written by build/icons.mjs: change the list there. */
import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement>
`
const draw = (names) => names.map((k) => `export const ${k} = (p: P) => <Icon size={${size(ICONS[k])}} d="${shape(ICONS[k])}" {...p} />`).join('\n')

writeFileSync('src/ui/icons.tsx', `${head}export const Icon = ({ size, d, ...p }: P & { size: number; d: string }) => (
  <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor" aria-hidden {...p}>
    <path d={d} />
  </svg>
)

${draw(Object.keys(ICONS).filter((k) => !LATER.includes(k)))}
export { Repeat } from './RepeatIcon'

/** Daymark's own mark: a calendar page whose fold is a sunrise. */
export const Logo = (p: P) => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden {...p}>
    <rect x="1.5" y="2.5" width="15" height="14" rx="3.5" fill="var(--accent)" />
    <path d="M1.5 7h15" stroke="var(--accent-fg)" strokeOpacity=".35" strokeWidth="1.25" />
    <path d="M5.5 13.25a3.5 3.5 0 0 1 7 0" fill="none" stroke="var(--accent-fg)" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M5.5 1v3M12.5 1v3" stroke="var(--fg)" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
)
`)
writeFileSync('src/ui/moreIcons.tsx', `${head}import { Icon } from './icons'

/* The ones only parts loaded on demand use, so the first visit doesn't carry them. */
${draw(LATER)}
`)

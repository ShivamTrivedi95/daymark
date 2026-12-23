/* A small set of 16 px line icons, drawn on one grid so they sit evenly beside text. */
import type { SVGProps } from 'react'

const base = { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const
type P = SVGProps<SVGSVGElement>

export const ChevronLeft = (p: P) => (<svg {...base} {...p}><path d="M10 3.5 5.5 8l4.5 4.5" /></svg>)
export const ChevronRight = (p: P) => (<svg {...base} {...p}><path d="M6 3.5 10.5 8 6 12.5" /></svg>)
export const Menu = (p: P) => (<svg {...base} {...p}><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" /></svg>)
export const Palette = (p: P) => (
  <svg {...base} {...p}>
    <path d="M8 1.75a6.25 6.25 0 1 0 0 12.5c.9 0 1.4-.55 1.4-1.25 0-.9-.7-1.15-.7-2 0-.8.65-1.35 1.45-1.35h1.4c1.6 0 2.7-1.2 2.7-2.9C14.25 4.2 11.45 1.75 8 1.75Z" />
    <circle cx="4.9" cy="7.4" r=".8" fill="currentColor" stroke="none" />
    <circle cx="7" cy="4.7" r=".8" fill="currentColor" stroke="none" />
    <circle cx="10.2" cy="4.9" r=".8" fill="currentColor" stroke="none" />
  </svg>
)
export const Lock = (p: P) => (<svg {...base} {...p}><rect x="3" y="7" width="10" height="7" rx="1.75" /><path d="M5.25 7V5.25a2.75 2.75 0 0 1 5.5 0V7" /></svg>)
export const Check = (p: P) => (<svg {...base} {...p}><path d="m3.5 8.5 3 3 6-7" /></svg>)
export const Pin = (p: P) => (<svg {...base} {...p}><path d="M8 14s4.25-3.9 4.25-7.25a4.25 4.25 0 0 0-8.5 0C3.75 10.1 8 14 8 14Z" /><circle cx="8" cy="6.75" r="1.5" /></svg>)
export const Video = (p: P) => (<svg {...base} {...p}><rect x="1.75" y="4" width="9" height="8" rx="1.75" /><path d="m10.75 7 3.5-2v6l-3.5-2" /></svg>)
export { Repeat } from './RepeatIcon'

/** The mark: a calendar page whose fold is a sunrise. */
export const Logo = (p: P) => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden {...p}>
    <rect x="1.5" y="2.5" width="15" height="14" rx="3.5" fill="var(--accent)" />
    <path d="M1.5 7h15" stroke="var(--accent-fg)" strokeOpacity=".35" strokeWidth="1.25" />
    <path d="M5.5 13.25a3.5 3.5 0 0 1 7 0" fill="none" stroke="var(--accent-fg)" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M5.5 1v3M12.5 1v3" stroke="var(--fg)" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
)
export const Pencil = (p: P) => (<svg {...base} {...p}><path d="M10.5 2.75 13.25 5.5 6 12.75l-3.25.5.5-3.25 7.25-7.25ZM9 4.25 11.75 7" /></svg>)
export const Copy = (p: P) => (<svg {...base} {...p}><rect x="5.25" y="5.25" width="8" height="8" rx="1.75" /><path d="M10.75 5.25v-1A1.5 1.5 0 0 0 9.25 2.75h-5a1.5 1.5 0 0 0-1.5 1.5v5a1.5 1.5 0 0 0 1.5 1.5h1" /></svg>)
export const Trash = (p: P) => (<svg {...base} {...p}><path d="M2.75 4.25h10.5M6.25 4.25V3a1 1 0 0 1 1-1h1.5a1 1 0 0 1 1 1v1.25M4.25 4.25l.6 8.4a1.5 1.5 0 0 0 1.5 1.35h3.3a1.5 1.5 0 0 0 1.5-1.35l.6-8.4" /></svg>)
export const Plus = (p: P) => (<svg {...base} {...p}><path d="M8 3v10M3 8h10" /></svg>)
export const More = (p: P) => (<svg {...base} {...p}><circle cx="3.5" cy="8" r=".9" fill="currentColor" stroke="none" /><circle cx="8" cy="8" r=".9" fill="currentColor" stroke="none" /><circle cx="12.5" cy="8" r=".9" fill="currentColor" stroke="none" /></svg>)
export const Close = (p: P) => (<svg {...base} {...p}><path d="M4 4l8 8M12 4l-8 8" /></svg>)
export const Download = (p: P) => (<svg {...base} {...p}><path d="M8 2.5v7.5M5 7l3 3 3-3M2.75 11.5v.75a1.5 1.5 0 0 0 1.5 1.5h7.5a1.5 1.5 0 0 0 1.5-1.5v-.75" /></svg>)
export const Upload = (p: P) => (<svg {...base} {...p}><path d="M8 10.5V3M5 6l3-3 3 3M2.75 11.5v.75a1.5 1.5 0 0 0 1.5 1.5h7.5a1.5 1.5 0 0 0 1.5-1.5v-.75" /></svg>)
export const Clock = (p: P) => (<svg {...base} {...p}><circle cx="8" cy="8" r="5.75" /><path d="M8 5v3.25l2 1.25" /></svg>)
export const Calendar = (p: P) => (<svg {...base} {...p}><rect x="2.25" y="3" width="11.5" height="10.75" rx="2" /><path d="M2.25 6.5h11.5M5.5 1.75v2.5M10.5 1.75v2.5" /></svg>)
export const Notes = (p: P) => (<svg {...base} {...p}><path d="M3 4h10M3 8h10M3 12h6" /></svg>)
export const Link = (p: P) => (<svg {...base} {...p}><path d="M6.75 9.25a2.75 2.75 0 0 0 3.9 0l2-2a2.75 2.75 0 0 0-3.9-3.9l-.6.6M9.25 6.75a2.75 2.75 0 0 0-3.9 0l-2 2a2.75 2.75 0 0 0 3.9 3.9l.6-.6" /></svg>)
export const Search = (p: P) => (<svg {...base} {...p}><circle cx="7" cy="7" r="4.25" /><path d="m10.25 10.25 3 3" /></svg>)
export const Command = (p: P) => (<svg {...base} {...p}><path d="M6 6V4.5A1.5 1.5 0 1 0 4.5 6H6Zm0 0v4m0-4h4m-4 4H4.5A1.5 1.5 0 1 0 6 11.5V10Zm0 0h4m0 0v1.5a1.5 1.5 0 1 0 1.5-1.5H10Zm0 0V6m0 0h1.5A1.5 1.5 0 1 0 10 4.5V6Z" /></svg>)
export const Bell = (p: P) => (<svg {...base} {...p}><path d="M4 6.75a4 4 0 0 1 8 0c0 3.25 1.25 4.25 1.25 4.25H2.75S4 10 4 6.75ZM6.75 13.25a1.35 1.35 0 0 0 2.5 0" /></svg>)
export const Globe = (p: P) => (<svg {...base} {...p}><circle cx="8" cy="8" r="5.75" /><path d="M2.25 8h11.5M8 2.25c1.6 1.6 2.4 3.5 2.4 5.75S9.6 12.15 8 13.75C6.4 12.15 5.6 10.25 5.6 8S6.4 3.85 8 2.25Z" /></svg>)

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
export const Repeat = (p: P) => (<svg {...base} {...p}><path d="M3 7V6a2 2 0 0 1 2-2h7.5M10.5 2l2 2-2 2M13 9v1a2 2 0 0 1-2 2H3.5M5.5 14l-2-2 2-2" /></svg>)

/** The mark: a calendar page whose fold is a sunrise. */
export const Logo = (p: P) => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden {...p}>
    <rect x="1.5" y="2.5" width="15" height="14" rx="3.5" fill="var(--accent)" />
    <path d="M1.5 7h15" stroke="var(--accent-fg)" strokeOpacity=".35" strokeWidth="1.25" />
    <path d="M5.5 13.25a3.5 3.5 0 0 1 7 0" fill="none" stroke="var(--accent-fg)" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M5.5 1v3M12.5 1v3" stroke="var(--fg)" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
)

/* Phosphor's "repeat" (MIT). On its own because the time grid uses it, and other projects install the grid without the rest of the icons. */
import type { SVGProps } from 'react'

export const Repeat = (p: SVGProps<SVGSVGElement>) => (
  <svg width={16} height={16} viewBox="0 0 256 256" fill="currentColor" aria-hidden {...p}>
    <path d="M20,128A76.1,76.1,0,0,1,96,52h99l-3.5-3.5a12,12,0,1,1,17-17l24,24a12,12,0,0,1,0,17l-24,24a12,12,0,0,1-17-17L195,76H96a52.1,52.1,0,0,0-52,52,12,12,0,0,1-24,0Zm204-12a12,12,0,0,0-12,12,52.1,52.1,0,0,1-52,52H61l3.5-3.5a12,12,0,1,0-17-17l-24,24a12,12,0,0,0,0,17l24,24a12,12,0,1,0,17-17L61,204h99a76.1,76.1,0,0,0,76-76A12,12,0,0,0,224,116Z" />
  </svg>
)

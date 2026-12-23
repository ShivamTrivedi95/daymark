import type { CSSProperties } from 'react'
import { fromHex } from '../../../src/theme/color'
import { buildTheme } from '../../../src/theme/engine'

export type WeekTheme = {
  /** Today, focus and buttons. Any hex colour: it's lightened or darkened if text on it would be hard to read. */
  accent?: string
  /** A hex colour the greys lean towards. */
  neutral?: string
  highContrast?: boolean
}

/** Every colour of the week as CSS variables, for light and dark at once. Pass it to the week as `style`. */
export function createTheme({ accent = '#4f5fce', neutral = '#8a8fa8', highContrast }: WeekTheme = {}): CSSProperties {
  const a = fromHex(accent)
  const n = fromHex(neutral)
  if (!a || !n) throw new Error('createTheme needs hex colours, like #0f766e')
  const of = (mode: 'light' | 'dark') => buildTheme({ mode, accent: { h: a.h, c: a.c }, neutral: { h: n.h, c: Math.min(n.c, 0.02) }, highContrast }).vars
  const light = of('light')
  const dark = of('dark')
  const vars: Record<string, string> = {}
  for (const k of Object.keys(light)) {
    if (k === 'shadow') vars['--shade'] = `light-dark(oklch(${light[k]}), oklch(${dark[k]}))`
    else if (!k.endsWith('-solid')) vars[`--${k}`] = `light-dark(${light[k]}, ${dark[k]})`
  }
  return vars as CSSProperties
}

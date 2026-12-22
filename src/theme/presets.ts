import type { ThemeInput } from './engine'

/*
  Curated starting points. Each is a whole mood (paper and ink, not just a recoloured accent),
  and each works in light and dark because the engine supplies the lightness.
*/
export type Preset = { id: string; name: string; accent: ThemeInput['accent']; neutral: ThemeInput['neutral'] }

export const PRESETS: Preset[] = [
  { id: 'graphite', name: 'Graphite', accent: { h: 272, c: 0.16 }, neutral: { h: 270, c: 0.008 } },
  { id: 'paper', name: 'Paper', accent: { h: 255, c: 0.15 }, neutral: { h: 85, c: 0.01 } },
  { id: 'midnight', name: 'Midnight', accent: { h: 245, c: 0.14 }, neutral: { h: 262, c: 0.028 } },
  { id: 'dune', name: 'Dune', accent: { h: 45, c: 0.15 }, neutral: { h: 70, c: 0.018 } },
  { id: 'forest', name: 'Forest', accent: { h: 158, c: 0.12 }, neutral: { h: 150, c: 0.014 } },
]

export const DEFAULT_PRESET = PRESETS[0]

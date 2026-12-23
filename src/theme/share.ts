import type { Preset } from './presets'

/*
  A theme is four numbers and a name, so it fits in a link. It goes after the "#", which browsers never
  send to a server: whoever hosts the page can't see which themes people pass around.
  Links and files come from strangers, so everything is checked and clamped on the way in.
*/

export type ThemeValues = Omit<Preset, 'id'>

const clamp = (v: number, hi: number) => Math.min(hi, Math.max(0, v))
const hue = (v: number) => ((v % 360) + 360) % 360
/** One plain line, short enough for its label. */
export const cleanName = (s: string) => [...s.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, 24).join('')

/** Null unless every number is a real one. */
export function readTheme(t: unknown): ThemeValues | null {
  const { name, accent, neutral } = (t ?? {}) as Partial<ThemeValues>
  const n = [accent?.h, accent?.c, neutral?.h, neutral?.c]
  if (!n.every((v): v is number => typeof v === 'number' && Number.isFinite(v))) return null
  return { name: cleanName(typeof name === 'string' ? name : '') || 'Shared theme', accent: { h: hue(n[0]), c: clamp(n[1], 0.25) }, neutral: { h: hue(n[2]), c: clamp(n[3], 0.03) } }
}

export function themeHash({ name, accent, neutral }: ThemeValues): string {
  const n = [accent.h, accent.c * 1000, neutral.h, neutral.c * 1000].map((v) => Math.round(v))
  return `#theme=1-${n.join('-')}-${encodeURIComponent(name)}`
}

export function parseThemeHash(hash: string): ThemeValues | null {
  const m = /^#theme=1-(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})-(.*)$/.exec(hash)
  if (!m) return null
  const [ah, ac, nh, nc] = m.slice(1, 5).map(Number)
  let name = ''
  try {
    name = decodeURIComponent(m[5])
  } catch {
    // A link cut short by a chat app still has its colours.
  }
  return readTheme({ name, accent: { h: ah, c: ac / 1000 }, neutral: { h: nh, c: nc / 1000 } })
}

export const themeFile = (t: ThemeValues) => JSON.stringify({ app: 'daymark-theme', version: 1, name: t.name, accent: t.accent, neutral: t.neutral }, null, 2)

/** A theme file's contents, or null if the text is something else. */
export function parseThemeFile(text: string): ThemeValues | null {
  try {
    const t = JSON.parse(text) as { app?: string }
    return t.app === 'daymark-theme' ? readTheme(t) : null
  } catch {
    return null
  }
}

/** Two themes that look the same once rounded for a link. */
export const sameTheme = (a: ThemeValues, b: ThemeValues) => themeHash({ ...a, name: '' }) === themeHash({ ...b, name: '' })

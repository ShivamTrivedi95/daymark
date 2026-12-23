import { getSettings, subscribe } from '../state/settings'
import { buildTheme, themeCss, type Mode } from './engine'
import { DEFAULT_PRESET, PRESETS } from './presets'
import type { ThemeValues } from './share'

const dark = matchMedia('(prefers-color-scheme: dark)')
export const DENSITY = { compact: 0.84, comfortable: 1, roomy: 1.2 }

export function resolvedMode(): Mode {
  const { mode } = getSettings()
  return mode === 'system' ? (dark.matches ? 'dark' : 'light') : mode
}

let lastCss = ''
let cached = ''
let preview: ThemeValues | null = null

/**
 * Writes the theme onto <html> and caches it, so the next visit paints the right colours before any
 * JavaScript runs. Switching themes cross-fades instead of flashing.
 */
export function applyTheme(animate = false) {
  const s = getSettings()
  const root = document.documentElement
  const theme = preview ?? [...PRESETS, ...s.themes].find((p) => p.id === s.preset) ?? DEFAULT_PRESET
  const mode = resolvedMode()
  // Sizes go in at once, outside the cross-fade: the grid measures them as soon as they change.
  const sizes = { '--density': String(DENSITY[s.density]), '--text': String(s.textSize) }
  for (const [k, v] of Object.entries(sizes)) if (root.style.getPropertyValue(k) !== v) root.style.setProperty(k, v)
  const built = buildTheme({ mode, accent: theme.accent, neutral: theme.neutral, highContrast: s.highContrast })
  const css = `${themeCss(built)};color-scheme:${mode};${Object.entries(sizes).map((e) => e.join(':')).join(';')}`
  const { themeColor } = built.meta
  if (!preview && css !== cached) {
    cached = css
    localStorage.setItem('daymark:theme-cache', JSON.stringify({ css, mode, themeColor }))
  }
  if (css === lastCss) return
  lastCss = css
  const write = () => {
    root.setAttribute('style', css)
    root.dataset.mode = mode
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', themeColor)
  }
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } }
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (animate && doc.startViewTransition && !reduce) doc.startViewTransition(write).ready.catch(() => {}) // A quicker change can cut one short; the colours still land.
  else write()
}

/** Shows a theme without choosing it: while its colours are being dragged, or when a shared one arrives. */
export function previewTheme(t: ThemeValues | null, animate = false) {
  preview = t
  applyTheme(animate)
}

export function startTheme() {
  applyTheme()
  subscribe(() => applyTheme(true))
  dark.addEventListener('change', () => applyTheme(true))
}

import { getSettings, subscribe } from '../state/settings'
import { buildTheme, themeCss, type Mode } from './engine'
import { DEFAULT_PRESET, PRESETS } from './presets'

const dark = matchMedia('(prefers-color-scheme: dark)')

export function resolvedMode(): Mode {
  const { mode } = getSettings()
  return mode === 'system' ? (dark.matches ? 'dark' : 'light') : mode
}

let lastCss = ''

/**
 * Writes the theme onto <html> and caches it, so the next visit paints the right colours before any
 * JavaScript runs. Switching themes cross-fades instead of flashing.
 */
export function applyTheme(animate = false) {
  const s = getSettings()
  const preset = PRESETS.find((p) => p.id === s.preset) ?? DEFAULT_PRESET
  const mode = resolvedMode()
  const theme = buildTheme({ mode, accent: preset.accent, neutral: preset.neutral, highContrast: s.highContrast })
  const css = themeCss(theme) + `;color-scheme:${mode}`
  if (css === lastCss) return
  lastCss = css
  const root = document.documentElement
  const write = () => {
    root.setAttribute('style', css)
    root.dataset.mode = mode
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme.meta.themeColor)
  }
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown }
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (animate && doc.startViewTransition && !reduce) doc.startViewTransition(write)
  else write()
  localStorage.setItem('almanac:theme-cache', JSON.stringify({ css, mode, themeColor: theme.meta.themeColor }))
}

export function startTheme() {
  applyTheme()
  subscribe(() => applyTheme(true))
  dark.addEventListener('change', () => applyTheme(true))
}

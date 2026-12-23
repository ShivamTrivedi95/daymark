import { getSettings, setSettings } from '../state/settings'
import { DENSITY } from '../theme/apply'

/** Zooming from the keyboard, or back to normal with 0. */
export function nudgeZoom(view: 1 | 3 | 7, factor: number) {
  const s = getSettings()
  const hour = document.querySelector('[data-hour]')?.getBoundingClientRect().height
  if (!hour) return
  const unit = parseFloat(getComputedStyle(document.documentElement).fontSize) * 3 * DENSITY[s.density]
  setSettings({ zoom: { ...s.zoom, [view]: factor ? Math.min(4, Math.max(0.5, (hour * factor) / unit)) : 1 } })
}

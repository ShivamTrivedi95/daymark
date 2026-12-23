import { useSyncExternalStore } from 'react'
import type { Preset } from '../theme/presets'

/*
  Preferences live in localStorage, not IndexedDB, because they're needed synchronously before the
  first paint: the theme, the first day of the week and the view decide what the very first frame looks like.
*/

export type ViewDays = 1 | 3 | 7
export type View = ViewDays | 'month' | 'agenda' | 'year'
export type Settings = {
  preset: string
  /** Themes made here or kept from a link. */
  themes: Preset[]
  density: 'compact' | 'comfortable' | 'roomy'
  /** Everything's size, as a multiple of the browser's own. */
  textSize: number
  /** How tall an hour is, per view, as a multiple of the density's own height. */
  zoom: Record<ViewDays, number>
  /** The live frame-time meter. */
  craft: boolean
  mode: 'system' | 'light' | 'dark'
  highContrast: boolean
  /** 1 = Monday … 7 = Sunday. Defaults to the locale's own first day. */
  firstDay: number
  hour12: boolean
  view: View
  showWeekends: boolean
  workStart: number
  workEnd: number
  /** The zone everything is shown in. Null follows the device. */
  timeZone: string | null
  /** A second set of hours beside the grid. */
  secondZone: string | null
  /** Minutes, for events made with a click, C or quick add. */
  defaultLength: number
  defaultCalendar: string | null
  /** Minutes before the start for new timed events, or null for none. */
  defaultReminder: number | null
  /** Your own proxy, for calendar links whose site doesn't let web pages read them. */
  proxy: string | null
}

const KEY = 'daymark:settings'

function localeDefaults(): Pick<Settings, 'firstDay' | 'hour12'> {
  try {
    const loc = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } }
    const firstDay = loc.getWeekInfo?.().firstDay ?? loc.weekInfo?.firstDay ?? 1
    const hc = new Intl.DateTimeFormat(navigator.language, { hour: 'numeric' }).resolvedOptions().hourCycle
    return { firstDay, hour12: hc === 'h12' || hc === 'h11' }
  } catch {
    return { firstDay: 1, hour12: false }
  }
}

const defaults: Settings = {
  preset: 'graphite',
  themes: [],
  density: 'comfortable',
  textSize: 1,
  zoom: { 1: 1, 3: 1, 7: 1 },
  craft: false,
  mode: 'system',
  highContrast: false,
  view: 7,
  showWeekends: true,
  workStart: 9,
  workEnd: 17,
  timeZone: null,
  secondZone: null,
  defaultLength: 60,
  defaultCalendar: null,
  defaultReminder: null,
  proxy: null,
  ...localeDefaults(),
}

let current: Settings = (() => {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return defaults
  }
})()

const listeners = new Set<() => void>()

export function getSettings() {
  return current
}

export function setSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch }
  localStorage.setItem(KEY, JSON.stringify(current))
  listeners.forEach((l) => l())
}

export function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings)
}

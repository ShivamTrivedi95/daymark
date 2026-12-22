import { useSyncExternalStore } from 'react'

/*
  Preferences live in localStorage, not IndexedDB, because they're needed synchronously before the
  first paint: the theme, the first day of the week and the view decide what the very first frame looks like.
*/

export type ViewDays = 1 | 3 | 7
export type View = ViewDays | 'month'
export type Settings = {
  preset: string
  mode: 'system' | 'light' | 'dark'
  highContrast: boolean
  /** 1 = Monday … 7 = Sunday. Defaults to the locale's own first day. */
  firstDay: number
  hour12: boolean
  view: View
  showWeekends: boolean
  workStart: number
  workEnd: number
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
  mode: 'system',
  highContrast: false,
  view: 7,
  showWeekends: true,
  workStart: 9,
  workEnd: 17,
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

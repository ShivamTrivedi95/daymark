import { useSyncExternalStore } from 'react'

/* The browser's own install prompt, kept until someone asks for it from Settings or ⌘K. */

type InstallEvent = Event & { prompt: () => Promise<void> }
let event: InstallEvent | null = null
const listeners = new Set<() => void>()
const set = (e: InstallEvent | null) => ((event = e), listeners.forEach((l) => l()))

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => (e.preventDefault(), set(e as InstallEvent)))
  window.addEventListener('appinstalled', () => set(null))
}

/** A function that offers to install Daymark, or null when it's installed already or the browser can't. */
export function useInstall(): (() => void) | null {
  const e = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => event)
  return e && (() => (set(null), void e.prompt()))
}

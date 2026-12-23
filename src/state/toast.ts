import { useSyncExternalStore } from 'react'

/* One short message at a time, with an optional action (Undo). A new message replaces the last. */

export type Toast = { id: number; message: string; action?: { label: string; run: () => void } }

let current: Toast | null = null
let timer: ReturnType<typeof setTimeout> | undefined
let seq = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function toast(message: string, action?: Toast['action'], ms = 6000) {
  current = { id: ++seq, message, action }
  clearTimeout(timer)
  timer = setTimeout(dismiss, ms)
  emit()
}

/** A message with something to press that a reload would lose, such as Undo. */
export const waitingToast = () => !!current?.action && current.action.label !== 'Reload'

export function dismiss() {
  current = null
  emit()
}

/** Keeps the message up while the pointer or focus is on it. */
export function hold(on: boolean) {
  clearTimeout(timer)
  if (!on) timer = setTimeout(dismiss, 4000)
}

export function useToast() {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => current)
}

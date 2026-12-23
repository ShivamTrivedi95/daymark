import { lazy, type ComponentType } from 'react'
import { toast, waitingToast } from '../state/toast'

/*
  Parts of the app that load when they're first needed. Publishing a new version removes the old one's files,
  so a page opened just before can ask for a part that's gone. Left alone, that failure takes the whole page
  down. Here the part keeps waiting instead, and the page reloads once, when nobody is in the middle of anything.
*/

const TRIED = 'daymark:updated-to'
const UPDATED = 'daymark:just-updated'
const QUIET = 1000

/** Like React's lazy, but a part that can't load stays in its loading state and tries again. */
export const part = <T extends ComponentType<any>>(load: () => Promise<{ default: T }>) =>
  lazy(async () => {
    for (let wait = 3000; ; wait = Math.min(wait * 1.5, 30_000)) {
      try {
        return await load()
      } catch {
        wanted = true
        await sleep(wait)
      }
    }
  })

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
let wanted = false // Someone asked for the missing part, rather than it being fetched ahead of time.
let looking = false
let held = false
let touched = 0

/** Typing, choosing, dragging, or a chance to undo: anything a reload would lose. */
function busy() {
  const open = [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].some((d) => !d.querySelector('[data-loading-part]'))
  const typing = document.activeElement?.matches('input:not([type=checkbox]), textarea, [contenteditable=true]')
  return open || typing || held || waitingToast() || performance.now() - touched < QUIET
}

/** The files a page starts from. Their names change with their contents, so together they say which version it is. */
const filesOf = (page: Document) =>
  [...page.querySelectorAll('script[type=module][src], link[rel=stylesheet][href]')].map((el) => new URL(el.getAttribute('src') ?? el.getAttribute('href')!, location.href).href)
const mine = typeof document === 'undefined' ? [] : filesOf(document) // Read at the start: parts add stylesheets of their own later.

/** The new version's files, or null when the page is current or the new files aren't all there yet. */
async function newVersion() {
  const page = await fetch('./', { cache: 'reload' })
  if (!page.ok) return null
  const theirs = filesOf(new DOMParser().parseFromString(await page.text(), 'text/html'))
  const added = theirs.filter((f) => !mine.includes(f))
  if (!added.length) return null
  const there = await Promise.all(added.map(async (f) => (await fetch(f, { cache: 'reload' })).ok))
  return there.every(Boolean) ? theirs.join(' ') : null
}

async function recover() {
  if (looking) return
  looking = true
  let told = false
  // The files can take a while to change over, and an old page can be kept for ten minutes.
  const until = Date.now() + 12 * 60_000
  for (let wait = 3000; Date.now() < until; wait = Math.min(wait * 1.5, 30_000)) {
    const next = await newVersion().catch(() => null)
    if (next && sessionStorage.getItem(TRIED) !== next) {
      while (busy()) await sleep(250)
      sessionStorage.setItem(TRIED, next)
      sessionStorage.setItem(UPDATED, '1')
      return location.reload()
    }
    if (wanted && !told && wait > 3000) {
      told = true
      toast("Part of Daymark didn't load. Trying again", { label: 'Reload', run: () => location.reload() }, 15_000)
    }
    await sleep(wait)
  }
  looking = false
}

export function watchForMissingParts() {
  window.addEventListener('vite:preloadError', () => void recover().catch(() => (looking = false)))
  const touch = (on: boolean) => () => ((held = on), (touched = performance.now()))
  window.addEventListener('pointerdown', touch(true), true)
  for (const end of ['pointerup', 'pointercancel', 'dragend']) window.addEventListener(end, touch(false), true)
  window.addEventListener('keydown', () => (touched = performance.now()), true)
  if (sessionStorage.getItem(UPDATED)) {
    sessionStorage.removeItem(UPDATED)
    toast('Daymark was just updated')
  }
}

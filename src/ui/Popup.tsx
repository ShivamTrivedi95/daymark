import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { Dialog, Modal, ModalOverlay } from 'react-aria-components'

/*
  Every dialog in the app. React Aria handles focus, Escape, clicks outside, and waits for the exit animation;
  the movement itself is CSS (index.css). On a wide screen it's a card in the middle. On a phone the same thing
  is a sheet that comes up from the bottom and can be pulled back down.
*/

type Props = {
  open: boolean
  onClose: () => void
  label: string
  /** Its widest, on a wide screen. */
  width?: string
  /** Near the top, for things you type into and pick from a list below. */
  top?: boolean
  className?: string
  children: ReactNode
}

export function Popup({ open, onClose, label, width = 'max-w-md', top, className = '', children }: Props) {
  useBack(open, onClose)
  return (
    <ModalOverlay isOpen={open} isDismissable onOpenChange={(v) => !v && onClose()} className={`scrim drawer-overlay ${top ? 'scrim-top' : 'scrim-sheet'}`}>
      <Modal className={`popup shadow-pop scroll-quiet ${width}`}>
        {!top && <div aria-hidden className="grab" onPointerDown={(e) => pullDown(e, onClose)}><span /></div>}
        <Dialog aria-label={label} className={`outline-none ${className}`}>{children}</Dialog>
      </Modal>
    </ModalOverlay>
  )
}

/** Keeps something on the page after it's closed until it has animated out. Each opening starts afresh. */
export function Stay<T>({ value, children }: { value: T | null | undefined | false; children: (value: T, open: boolean) => ReactNode }) {
  const open = value !== null && value !== undefined && value !== false
  const [kept, setKept] = useState<{ value: T | null; open: boolean; id: number }>({ value: open ? value : null, open, id: 0 })
  if (open !== kept.open || (open && value !== kept.value)) setKept({ value: open ? value : kept.value, open, id: kept.id + (open && !kept.open ? 1 : 0) })
  useEffect(() => {
    if (kept.open || kept.value === null) return
    const leaving = () => [...document.querySelectorAll('[data-exiting]')].some((e) => e.getAnimations().some((a) => a.playState === 'running'))
    const done = () => (leaving() ? (id = setTimeout(done, 200)) : setKept((k) => (k.open ? k : { ...k, value: null })))
    let id = setTimeout(done, 300)
    return () => clearTimeout(id)
  }, [kept])
  return kept.value === null ? null : <Kept key={kept.id}>{children(kept.value, kept.open)}</Kept>
}
const Kept = ({ children }: { children: ReactNode }) => children

type Watcher = { onclose: (() => void) | null; destroy: () => void }

/** Android's back button or gesture closes what's open, as it does in an app, instead of leaving the calendar. */
// oxlint-disable-next-line react/only-export-components -- the drawer in App uses it too
export function useBack(open: boolean, onClose: () => void) {
  const close = useRef(onClose)
  useEffect(() => void (close.current = onClose))
  useEffect(() => {
    const Back = (window as { CloseWatcher?: new () => Watcher }).CloseWatcher
    if (!open || !Back || !matchMedia('(pointer: coarse)').matches) return
    const w = new Back()
    w.onclose = () => close.current()
    return () => ((w.onclose = null), w.destroy())
  }, [open])
}

/** Pulls a sheet down by its handle. Past a third of the way, or with a flick, it closes; otherwise it springs back. */
function pullDown(e: ReactPointerEvent<HTMLElement>, close: () => void) {
  const grab = e.currentTarget
  const sheet = grab.parentElement!
  const from = e.clientY
  const at = e.timeStamp
  let dy = 0
  grab.setPointerCapture(e.pointerId)
  const move = (ev: PointerEvent) => (sheet.style.translate = `0 ${(dy = Math.max(0, ev.clientY - from))}px`)
  const up = (ev: PointerEvent) => {
    grab.removeEventListener('pointermove', move)
    const flick = dy > 24 && dy / Math.max(1, ev.timeStamp - at) > 0.5
    if (ev.type === 'pointerup' && (flick || dy > sheet.offsetHeight / 3)) return close()
    sheet.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 260, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' })
    sheet.style.translate = ''
  }
  grab.addEventListener('pointermove', move)
  grab.addEventListener('pointerup', up, { once: true })
  grab.addEventListener('pointercancel', up, { once: true })
}

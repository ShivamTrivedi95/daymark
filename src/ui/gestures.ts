/*
  Two gestures on the calendar itself, loaded after the first screen:
  - Zoom: a pinch, or Ctrl and the wheel (which is also what a trackpad pinch sends). The time under the
    fingers stays under them.
  - Swipe: one finger sideways follows the finger and moves to the next days.
  Both write to the page directly and tell React only when they end, so they keep up with the finger.
  The grid has touch-action: pan-y, so up and down is still the browser's own scrolling.
*/

type Options = { onSwipe: (dir: number) => void; onZoom?: (zoom: number) => void; density?: number }

export function attachGestures(el: HTMLElement, get: () => Options): () => void {
  const off = new AbortController()
  const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, passive = true) => el.addEventListener(type, fn, { passive, signal: off.signal })

  /* ---- Zoom */
  const hour = () => el.querySelector<HTMLElement>('[data-hour]')!.getBoundingClientRect().height
  let commit = 0
  const zoomBy = (factor: number, y: number) => {
    const { onZoom, density = 1 } = get()
    const col = el.querySelector('[data-day-col]')
    if (!onZoom || !col) return
    const unit = parseFloat(getComputedStyle(document.documentElement).fontSize) * 3 * density
    const before = hour()
    // From what's drawn, not from the setting: a tall screen may already stretch hours past it.
    const zoom = Math.min(4, Math.max(0.5, (before * factor) / unit))
    const at = y - col.getBoundingClientRect().top
    el.style.setProperty('--zoom', String(zoom))
    el.scrollTop += at * (hour() / before - 1)
    el.dispatchEvent(new CustomEvent('zoomed'))
    clearTimeout(commit)
    commit = window.setTimeout(() => onZoom(zoom), 180) // The view that was zoomed, even if another is showing by then.
  }
  if (get().onZoom)
    on('wheel', (e) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      const d = e.deltaMode ? e.deltaY * 16 : e.deltaY
      zoomBy(Math.exp(-Math.max(-24, Math.min(24, d)) * 0.01), e.clientY)
    }, false)

  /* ---- Fingers */
  let swipe: { x: number; y: number; t: number; dx: number; locked: boolean } | null = null
  let pinch = 0
  const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
  const settle = () => {
    if (!swipe?.locked) return void (swipe = null)
    swipe = null
    el.dataset.swiping = 'back'
    el.style.setProperty('--swipe', '0px')
    setTimeout(() => !swipe && delete el.dataset.swiping, 220)
  }
  const pinching = (e: TouchEvent) => {
    if (e.touches.length !== 2) return
    if (e.cancelable) e.preventDefault()
    const now = spread(e.touches)
    if (pinch) zoomBy(now / pinch, (e.touches[0].clientY + e.touches[1].clientY) / 2)
    pinch = now
  }

  on('touchstart', (e) => {
    if (e.touches.length === 2 && get().onZoom) {
      settle()
      pinch = spread(e.touches)
      // Only while two fingers are down, so ordinary scrolling never waits for a listener.
      el.addEventListener('touchmove', pinching, { passive: false, signal: off.signal })
    } else if (e.touches.length === 1 && !(e.target as HTMLElement).closest('[data-handle]')) {
      swipe = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp, dx: 0, locked: false }
    }
  })
  on('touchmove', (e) => {
    if (!swipe || e.touches.length !== 1) return
    // Once an event is lifted the finger is carrying it, not turning the page.
    if (document.documentElement.dataset.dragging) return settle()
    const dx = e.touches[0].clientX - swipe.x
    const dy = e.touches[0].clientY - swipe.y
    if (!swipe.locked) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return void (swipe = null)
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return
      swipe.locked = true
      el.dataset.swiping = ''
    }
    swipe.dx = dx
    // Drags at half speed: the next days aren't drawn yet, so it hints at them instead of leaving a gap.
    el.style.setProperty('--swipe', `${dx * 0.5}px`)
  })
  const lift = (e: TouchEvent) => {
    if (e.touches.length < 2 && pinch) {
      pinch = 0
      el.removeEventListener('touchmove', pinching)
    }
    if (e.touches.length || !swipe) return
    const { dx, t, locked } = swipe
    const fast = Math.abs(dx) / Math.max(1, e.timeStamp - t) > 0.45
    if (locked && e.type === 'touchend' && (Math.abs(dx) > el.clientWidth * 0.25 || (fast && Math.abs(dx) > 30))) {
      swipe = null
      delete el.dataset.swiping
      get().onSwipe(dx < 0 ? 1 : -1)
    } else settle()
  }
  on('touchend', lift)
  on('touchcancel', lift)

  /* A pen draws and drags like a mouse. Browsers would scroll with it instead, so once one has been seen
     hovering or touching, its own touches are kept from scrolling. */
  let pen = false
  const watch = (e: PointerEvent) => {
    if (e.pointerType === 'pen' && !pen) {
      pen = true
      on('touchstart', (t) => (t.touches[0] as Touch & { touchType?: string }).touchType !== 'direct' && penDown && t.cancelable && t.preventDefault(), false)
    }
  }
  let penDown = false
  on('pointerover', watch)
  on('pointerdown', (e) => (watch(e), (penDown = e.pointerType === 'pen')))
  on('pointerup', () => (penDown = false))

  return () => (off.abort(), clearTimeout(commit))
}

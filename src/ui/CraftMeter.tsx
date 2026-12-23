import { useEffect, useRef, useState } from 'react'
import { setSettings } from '../state/settings'
import { Close } from './icons'

/*
  The numbers behind "feels instant", live, so anyone can check them: how long each frame took, how long the
  last click or key took to show, and anything that blocked the page. Plus slow motion, to look at the
  animations properly. The meter draws straight to a canvas and updates its text twice a second, so it
  hardly shows up in its own measurements.
*/

const W = 176
const H = 36
const SLOW = 0.15

export default function CraftMeter({ open, raised }: { open: boolean; raised: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [slow, setSlow] = useState(false)
  const [read, setRead] = useState({ frame: 0, worst: 0, input: 0, blocked: 0, blocks: 0 })

  useEffect(() => {
    const frames: number[] = []
    let input = 0
    let blocked = 0
    const watch = (type: string, fn: (e: PerformanceEntry & { interactionId?: number }) => void, more = {}) => {
      try {
        const o = new PerformanceObserver((l) => l.getEntries().forEach(fn))
        o.observe({ type, ...more })
        return () => o.disconnect()
      } catch {
        return () => {} // Not every browser reports these; the frame times still work.
      }
    }
    const stop = [
      watch('event', (e) => e.interactionId && (input = e.duration), { durationThreshold: 16 }),
      watch('longtask', () => blocked++),
    ]
    const g = canvas.current!.getContext('2d')!
    const dpr = devicePixelRatio
    canvas.current!.width = W * dpr
    canvas.current!.height = H * dpr
    g.scale(dpr, dpr)
    let last = 0
    let said = 0
    let raf = requestAnimationFrame(function step(t) {
      raf = requestAnimationFrame(step)
      const took = t - last
      last = t
      if (took > 1000 || took === t) return // The tab was in the background.
      frames.push(took)
      if (frames.length > W / 2) frames.shift()
      const css = getComputedStyle(document.documentElement)
      g.clearRect(0, 0, W, H)
      // 60 frames a second sits on the line. Taller means slower.
      g.fillStyle = css.getPropertyValue('--line-strong')
      g.fillRect(0, H - 16.7 / 1.5, W, 1)
      frames.forEach((f, i) => {
        g.fillStyle = css.getPropertyValue(f > 25 ? '--now' : '--accent')
        const h = Math.max(1, Math.min(H, f / 1.5))
        g.fillRect(i * 2, H - h, 1.5, h)
      })
      if (t - said < 500) return
      said = t
      const sorted = [...frames].sort((a, b) => a - b)
      setRead({ frame: sorted[Math.floor(sorted.length / 2)], worst: sorted[sorted.length - 1], input, blocked, blocks: document.querySelectorAll('[data-key]').length })
    })
    return () => (cancelAnimationFrame(raf), stop.forEach((s) => s()))
  }, [])

  // Every animation in the app, whichever way it was started, passes through here.
  useEffect(() => {
    if (!slow) return
    let raf = requestAnimationFrame(function step() {
      for (const a of document.getAnimations()) if (a.playbackRate === 1) a.playbackRate = SLOW
      raf = requestAnimationFrame(step)
    })
    return () => {
      cancelAnimationFrame(raf)
      for (const a of document.getAnimations()) a.playbackRate = 1
    }
  }, [slow])

  const rows: [string, string, string][] = [
    ['Frame', read.frame ? `${read.frame.toFixed(1)} ms` : '…', `${read.frame ? Math.round(1000 / read.frame) : '…'} a second, worst ${read.worst.toFixed(0)} ms`],
    ['Input', read.input ? `${read.input} ms` : 'Under 16 ms', 'last click or key'],
    ['Blocked', `${read.blocked}×`, 'longer than 50 ms'],
    ['Events', String(read.blocks), 'drawn right now'],
  ]
  return (
    <aside aria-label="Craft meter" data-exiting={!open || undefined} className={`toast fold-safe shadow-pop fixed z-40 w-[13rem] rounded-(--radius-lg) bg-raised p-3 text-2xs ${raised ? 'bottom-[calc(4.25rem+env(safe-area-inset-bottom))] left-3' : 'bottom-3 right-3'}`}>
      <div className="mb-1.5 flex items-center justify-between">
        <h2 className="font-semibold">Craft meter</h2>
        <button type="button" aria-label="Hide the craft meter" onClick={() => setSettings({ craft: false })} className="-my-1 -mr-1.5 grid size-7 place-items-center rounded-md text-muted outline-none hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-focus"><Close className="size-3" /></button>
      </div>
      <canvas ref={canvas} aria-hidden style={{ width: W, height: H }} className="mb-2" />
      <dl className="tnum flex flex-col gap-0.5">
        {rows.map(([k, v, more]) => <div key={k} className="flex flex-wrap gap-x-2"><dt className="w-11 text-muted">{k}</dt><dd className="font-medium">{v}</dd><dd className="w-full truncate pl-13 text-muted">{more}</dd></div>)}
      </dl>
      <button type="button" role="switch" aria-checked={slow} data-selected={slow || undefined} onClick={() => setSlow(!slow)} className="switch mt-2 flex w-full items-center justify-between rounded outline-none focus-visible:ring-2 focus-visible:ring-focus">Slow motion<span className="switch-track"><span className="switch-thumb" /></span></button>
    </aside>
  )
}

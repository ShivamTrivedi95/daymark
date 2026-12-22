import { useEffect, useState, useSyncExternalStore } from 'react'

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia(query)
      m.addEventListener('change', cb)
      return () => m.removeEventListener('change', cb)
    },
    () => matchMedia(query).matches,
  )
}

/** The current time, refreshed on the minute boundary so the "now" line moves in step with the clock. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>
    const tick = () => {
      setNow(Date.now())
      t = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 20)
    }
    t = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 20)
    return () => clearTimeout(t)
  }, [])
  return now
}

export type Layout = 'phone' | 'tablet' | 'laptop' | 'desktop'

/** Phone below 600 px, tablet to 900, laptop to 1200 (narrow sidebar), desktop beyond. */
export function useLayout(): Layout {
  const sm = useMedia('(width >= 37.5rem)')
  const md = useMedia('(width >= 56.25rem)')
  const lg = useMedia('(width >= 75rem)')
  return lg ? 'desktop' : md ? 'laptop' : sm ? 'tablet' : 'phone'
}

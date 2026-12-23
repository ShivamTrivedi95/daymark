import { useSyncExternalStore } from 'react'

/*
  How tall an hour is drawn, against the 3rem the event text was designed for. CSS does the drawing
  (.time-grid in week.css); this mirrors its formula so blocks know how many lines of text they have room for.
  It moves in steps, so zooming doesn't re-render every event on every frame.
*/

const STEPS = [0.5, 0.65, 0.8, 1, 1.35, 1.8, 2.5]

/** The height hours can fill in pixels, and one rem, for a grid that sits inside someone else's page. */
export type Room = { px: number; rem: number }

export function useHourScale(density: number, zoom: number, textSize: number, room?: Room): number {
  return useSyncExternalStore(
    (cb) => (window.addEventListener('resize', cb), () => window.removeEventListener('resize', cb)),
    () => {
      // The same three steps up for very large screens as the stylesheet.
      const rem = 16 * textSize * (innerWidth >= 3600 ? 1.5 : innerWidth >= 3000 ? 1.3125 : innerWidth >= 2400 ? 1.125 : 1)
      const fits = room ? room.px / room.rem : innerHeight / rem - 7.75
      const scale = Math.max(fits / 24, 3 * density * zoom) / 3
      return STEPS.findLast((s) => s <= scale + 0.02) ?? STEPS[0]
    },
  )
}

/** The shortest a block is drawn, in minutes: always about 16 px, enough for one line and a finger. */
export const minMinutes = (scale: number) => Math.min(40, Math.max(15, Math.round(20 / scale)))

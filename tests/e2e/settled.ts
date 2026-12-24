import type { Page } from '@playwright/test'

/**
 * Waits until the calendar has stopped moving after a page load. The hours find their height a moment after the
 * events appear. If Playwright sees an event move as it's about to click, it retries by scrolling the calendar
 * itself, which can push it sideways to another week, where that event can't be clicked any more.
 */
export async function settled(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        let was = ''
        let still = 0
        const look = () => {
          const grid = document.querySelector('.time-grid')
          const event = grid?.querySelector('[data-day-col] .ev')?.getBoundingClientRect()
          const now = [grid?.scrollTop, grid?.scrollLeft, grid?.scrollHeight, grid?.querySelectorAll('.wk-stop').length, event?.top, event?.height].join()
          still = now === was ? still + 1 : 0
          was = now
          if (still < 20) requestAnimationFrame(look)
          else done()
        }
        look()
      }),
  )
}

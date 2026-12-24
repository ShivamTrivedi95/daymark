import { expect, test } from '@playwright/test'

/* Days with hundreds of events: where they end up, not only how fast they get there. */

const outside = () => {
  const evs = [...document.querySelectorAll('[data-day-col] .ev')]
  return { drawn: evs.length, outside: evs.filter((e) => {
    const [r, day] = [e.getBoundingClientRect(), e.closest('[data-day-col]')!.getBoundingClientRect()]
    return r.width < 1 || r.left < day.left - 0.5 || r.right > day.right + 0.5
  }).length }
}

for (const [name, width] of [['laptop', 1280], ['phone', 390]] as const)
  test(`2,000 events in a week all stay inside their day on a ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/?stress=2000')
    let drawn = -1
    // Packed days fill in a few events at a time.
    await expect.poll(async () => { const was = drawn; drawn = (await page.evaluate(outside)).drawn; return drawn > 250 && drawn === was }, { intervals: [700], timeout: 15_000 }).toBe(true)
    expect((await page.evaluate(outside)).outside).toBe(0)
  })

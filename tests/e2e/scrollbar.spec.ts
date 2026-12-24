import { expect, test, type Page } from '@playwright/test'

/* With a scrollbar that takes up room, as on Windows. Playwright hides them unless told not to. */
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } })

const firstDay = (page: Page) => page.locator('[data-day-col]').first().getAttribute('aria-label')

for (const view of [1, 3, 7])
  test(`the date stays put after loading, ${view} days at a time`, async ({ page }) => {
    await page.addInitScript((view) => localStorage.setItem('daymark:settings', JSON.stringify({ view })), view)
    await page.goto('/')
    await expect(page.locator('[data-day-col]')).toHaveCount(view)
    const grid = page.getByTestId('grid')
    expect(await grid.evaluate((e: HTMLElement) => e.offsetWidth - e.clientWidth)).toBeGreaterThan(0)
    const start = await firstDay(page)
    if (view < 7) expect(new Date(start!).toDateString()).toBe(new Date().toDateString())
    await page.waitForTimeout(1500)
    expect(await firstDay(page)).toBe(start)
    // Moving on goes exactly one view along, and rests there.
    await page.keyboard.press('j')
    await page.waitForTimeout(1500)
    expect((Date.parse((await firstDay(page))!) - Date.parse(start!)) / 86_400_000).toBeCloseTo(view, 0)
    // The last day ends where the scrollbar starts, not under it.
    const over = () => grid.evaluate((e) => Math.abs([...e.querySelectorAll('[data-day-col]')].at(-1)!.getBoundingClientRect().right - e.getBoundingClientRect().left - e.clientWidth))
    await expect.poll(over).toBeLessThan(1)
  })

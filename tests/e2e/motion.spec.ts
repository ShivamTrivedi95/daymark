import { expect, test, type Page } from '@playwright/test'
import { settled } from './settled'

/* Swiping through time, and how popups come and go. */

async function open(page: Page) {
  await page.goto('/')
  await page.locator('[data-day-col] .ev').first().waitFor()
  await settled(page)
  await expect(page.locator('.wk-stop').nth(2)).toBeAttached() // The days either side are in.
}
const firstDay = async (page: Page) => Date.parse((await page.locator('[data-day-col]').first().getAttribute('aria-label'))!) / 86_400_000
/** Counts frames in which some of the calendar had no day drawn on it. */
const watchForGaps = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { gaps: number }
    w.gaps = 0
    const grid = document.querySelector('.time-grid')!
    const edge = document.querySelector('[data-pinned]')!.getBoundingClientRect().right
    const look = () => {
      const cols = [...grid.querySelectorAll('.wk-column')].map((c) => c.getBoundingClientRect())
      if (Math.min(...cols.map((r) => r.left)) > edge + 1 || Math.max(...cols.map((r) => r.right)) < grid.clientWidth - 1) w.gaps++
      requestAnimationFrame(look)
    }
    look()
  })
const gaps = (page: Page) => page.evaluate(() => (window as unknown as { gaps: number }).gaps)

test.describe('by touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } })

  async function flicks(page: Page, dx: number, times: number) {
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: 421 }] })
    for (let n = 0; n < times; n++) {
      const from = 195 - dx / 2
      await touch('touchStart', from)
      for (let i = 1; i <= 6; i++) await touch('touchMove', from + (dx * i) / 6)
      await touch('touchEnd')
      await page.waitForTimeout(100)
    }
  }

  test('quick swipes run on through the days with nothing blank, and rest on one', async ({ page }) => {
    await open(page)
    const start = await firstDay(page)
    await watchForGaps(page)
    await flicks(page, -170, 6)
    await expect.poll(() => firstDay(page)).toBeGreaterThan(start + 3)
    // Where it says it is, and where it is, agree: nothing pulled it back.
    await expect.poll(async () => Math.abs((await page.locator('[data-day-col]').first().boundingBox())!.x - (await page.locator('[data-pinned]').boundingBox())!.width)).toBeLessThan(1.5)
    await flicks(page, 170, 9)
    await expect.poll(() => firstDay(page)).toBeLessThan(start)
    expect(await gaps(page)).toBe(0)
    const off = () => page.evaluate(() => Math.abs(document.querySelector('[data-day-col]')!.getBoundingClientRect().left - document.querySelector('[data-pinned]')!.getBoundingClientRect().right))
    await expect.poll(off).toBeLessThan(1)
  })

  test('the month swipes too, one at a time', async ({ page }) => {
    await open(page)
    await page.getByText('Month', { exact: true }).click()
    await expect(page.locator('.page')).toHaveCount(3)
    const title = await page.locator('h1').textContent()
    await flicks(page, -280, 1)
    await expect(page.locator('h1')).not.toHaveText(title!)
    await expect(page.locator('.page:not([inert]) [data-date]').first()).toBeInViewport()
  })

  test('dialogs are sheets that slide, and the handle pulls them away', async ({ page }) => {
    await open(page)
    await page.getByRole('button', { name: 'New event' }).click()
    const sheet = page.locator('.popup')
    await expect(sheet).toBeVisible()
    await expect.poll(() => sheet.evaluate((e) => Math.round(innerHeight - e.getBoundingClientRect().bottom))).toBe(0)
    const box = (await page.locator('.grab').boundingBox())!
    await page.mouse.move(195, box.y + 10)
    await page.mouse.down()
    await page.mouse.move(195, box.y + 420, { steps: 6 })
    await page.mouse.up()
    await expect(sheet).toHaveCount(0)
  })
})

test('moving by a week scrolls there, with both weeks drawn on the way', async ({ page }) => {
  await open(page)
  const start = await firstDay(page)
  await watchForGaps(page)
  for (let i = 0; i < 3; i++) await page.keyboard.press('j')
  await expect.poll(() => firstDay(page)).toBe(start + 21)
  await page.keyboard.press('t')
  await expect.poll(() => firstDay(page)).toBe(start)
  expect(await gaps(page)).toBe(0)
  await expect(page.locator('[data-day-col]')).toHaveCount(7)
})

test('days off screen are out of reach of the keyboard and screen readers', async ({ page }) => {
  await open(page)
  await expect(page.locator('.wk-column')).toHaveCount(21)
  expect(await page.locator('.wk-column:not([data-day-col]):not([inert]), .wk-day:not([inert])').count()).toBe(7)
})

for (const [name, key] of [['New event', 'c'], ['Quick add', 'q'], ['Find a free slot', 'f'], ['Settings', ','], ['Keyboard shortcuts', '?'], ['Commands', 'g']])
  test(`${name} animates in and out`, async ({ page }) => {
    await open(page)
    await page.evaluate(() => {
      const seen: string[] = ((window as unknown as { seen: string[] }).seen = [])
      addEventListener('animationstart', (e) => (e.target as HTMLElement).classList.contains('popup') && seen.push(e.animationName), true)
    })
    const seen = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen)
    await page.keyboard.press(key)
    await expect(page.getByRole('dialog', { name })).toBeVisible()
    await expect.poll(seen).toEqual(['pop'])
    await page.keyboard.press('Escape')
    await expect.poll(seen).toEqual(['pop', 'pop-out'])
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

test('day names, the time zone and the hour line are in line', async ({ page }) => {
  await open(page)
  const at = await page.evaluate(() => {
    const base = (sel: string) => {
      const el = document.querySelector(sel)!
      const mark = Object.assign(document.createElement('span'), { style: 'display:inline-block' })
      el.append(mark)
      const y = mark.getBoundingClientRect().bottom
      mark.remove()
      return y
    }
    const right = [...document.querySelectorAll('.wk-pin')].map((e) => e.getBoundingClientRect().right)
    return { zone: base('.wk-zone > span'), day: base('.wk-day:not([inert]) .wk-name'), right }
  })
  expect(Math.abs(at.zone - at.day)).toBeLessThan(0.6)
  expect(new Set(at.right).size).toBe(1)
})

test('an empty week can still be reached and scrolled by keyboard', async ({ page }) => {
  await open(page)
  const grid = page.getByTestId('grid')
  await expect(grid).not.toHaveAttribute('tabindex')
  await page.getByRole('button', { name: 'Clear sample' }).click()
  await expect(page.locator('[data-day-col] .ev')).toHaveCount(0)
  await expect(grid).toHaveAttribute('tabindex', '0')
  await grid.focus()
  const top = await grid.evaluate((e) => e.scrollTop)
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => grid.evaluate((e) => e.scrollTop)).toBeGreaterThan(top)
})

test.describe('on a phone that stalls', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } })

  test('a swipe is not taken for a long press', async ({ page }) => {
    await open(page)
    const start = await firstDay(page)
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: 500 }] })
    // The page freezes for longer than a long press, starting just after the finger lands.
    await page.evaluate(() => addEventListener('pointerdown', () => setTimeout(() => { for (const t = performance.now(); performance.now() - t < 600; );  }, 0), { once: true }))
    await touch('touchStart', 320)
    const moves = [300, 260, 220, 180, 140].map((x) => touch('touchMove', x))
    await Promise.all(moves)
    await touch('touchEnd')
    await expect.poll(() => firstDay(page)).toBeGreaterThan(start)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
})

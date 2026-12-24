import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { settled } from './settled'

// Every width from a 320 px phone to a 3840 px 4K screen that the layout changes at, plus common devices.
const SIZES: [number, number, string][] = [
  [320, 640, 'small phone'], [360, 780, 'Android phone'], [375, 812, 'iPhone mini'], [393, 852, 'iPhone'], [430, 932, 'iPhone Pro Max'],
  [599, 900, 'phone edge'], [600, 900, 'tablet edge'], [690, 840, 'open foldable'], [768, 1024, 'iPad portrait'], [834, 1194, 'iPad Pro portrait'],
  [899, 700, 'laptop edge'], [1024, 768, 'iPad landscape'], [1199, 800, 'desktop edge'], [1280, 800, 'laptop'], [1440, 900, 'MacBook'],
  [1920, 1080, '1080p'], [2560, 1440, '1440p'], [3840, 2160, '4K'],
]

async function open(page: Page, mode: 'light' | 'dark' = 'dark') {
  await page.addInitScript((m) => localStorage.setItem('daymark:settings', JSON.stringify({ mode: m, firstDay: 1, hour12: true })), mode)
  await page.goto('/')
  await page.getByTestId('grid').locator('[data-day-col] button').first().waitFor()
  await settled(page)
}

for (const [w, h, name] of SIZES)
  test(`fits a ${name} (${w}×${h})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h })
    await open(page)
    const overflow = await page.evaluate(() => {
      const out: string[] = []
      if (document.documentElement.scrollWidth > innerWidth) out.push(`page is ${document.documentElement.scrollWidth}px wide`)
      for (const el of document.querySelectorAll<HTMLElement>('header *, nav *')) {
        const r = el.getBoundingClientRect()
        if (r.width && (r.right > innerWidth + 0.5 || r.left < -0.5) && !el.closest('[data-exiting]')) out.push(`${el.tagName} ${el.textContent?.slice(0, 20)}`)
      }
      return out
    })
    expect(overflow).toEqual([])
    const days = await page.getByTestId('grid').locator('[data-day-col]').count()
    expect(days).toBe(w < 360 ? 1 : w < 600 ? 3 : 7)
  })

for (const mode of ['light', 'dark'] as const)
  for (const [w, h] of [[1440, 900], [390, 844]] as const)
    test(`no accessibility problems, ${mode}, ${w}px`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h })
      await open(page, mode)
      const r = await new AxeBuilder({ page }).analyze()
      expect(r.violations.map((v) => `${v.id}: ${v.nodes.length} × ${v.nodes[0]?.target}`)).toEqual([])
    })

test('moves between weeks and views from the keyboard', async ({ page }) => {
  await open(page)
  const title = page.locator('h1')
  const days = page.getByTestId('grid').locator('[data-day-col]')
  const first = await days.first().getAttribute('aria-label')
  await page.keyboard.press('j')
  await expect(days.first()).not.toHaveAttribute('aria-label', first!)
  await page.keyboard.press('t')
  await expect(days.first()).toHaveAttribute('aria-label', first!)
  await page.keyboard.press('d')
  await expect(days).toHaveCount(1)
  await page.keyboard.press('x')
  await expect(days).toHaveCount(3)
  await page.keyboard.press('w')
  await expect(days).toHaveCount(7)
  await expect(title).toBeVisible()
})

test('hides a calendar from the sidebar', async ({ page }) => {
  await open(page)
  const before = await page.getByTestId('grid').getByRole('button', { name: /^Gym/ }).count()
  expect(before).toBeGreaterThan(0)
  await page.getByRole('checkbox', { name: 'Fitness' }).click({ force: true })
  await expect(page.getByTestId('grid').getByRole('button', { name: /^Gym/ })).toHaveCount(0)
})

test('remembers the theme and paints it before any script runs', async ({ page }) => {
  await open(page, 'light')
  await page.getByRole('button', { name: 'Appearance' }).click()
  await page.getByRole('radio', { name: 'Dark' }).click({ force: true })
  await page.keyboard.press('Escape')
  await page.route('**/*.js', (r) => r.abort())
  await page.reload()
  const mode = await page.evaluate(() => document.documentElement.dataset.mode)
  expect(mode).toBe('dark')
})

test('opens an event’s details, and closes them with Escape', async ({ page }) => {
  await open(page)
  const block = page.getByTestId('grid').getByRole('button', { name: /^Design review/ }).first()
  await block.click()
  const dialog = page.getByRole('dialog', { name: /Design review/ })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Room 2')
  await expect(dialog).toContainText('Work')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(block).toBeFocused()
})

test('keeps events under the pinned header while scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 690, height: 840 })
  await open(page)
  await page.getByTestId('grid').evaluate((el) => (el.scrollTop += 300))
  const covered = await page.evaluate(() => {
    const header = document.querySelector('[data-testid=grid] .wk-head')!.getBoundingClientRect()
    const x = innerWidth * 0.6
    const top = document.elementFromPoint(x, header.top + 4)
    return !!top?.closest('.wk-head')
  })
  expect(covered).toBe(true)
})

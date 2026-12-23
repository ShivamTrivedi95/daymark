import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

/* A new version is published while a page from the old one is open: the old files are gone. */

type Site = { gone: RegExp | null; next: boolean; loads: number }

async function visit(page: Page, gone: RegExp | null = null): Promise<Site> {
  const site: Site = { gone, next: false, loads: 0 }
  const html = readFileSync('dist/index.html', 'utf8')
  // The next version is the same app with one file under a new name. Its styles: a second copy of the code would run twice.
  await page.route(/\/(\?.*)?$/, (r) => {
    if (r.request().isNavigationRequest()) site.loads++
    return r.fulfill({ contentType: 'text/html', body: site.next ? html.replace(/(\/app-[^"]+\.css)/, '$1?next') : html })
  })
  await page.route(/\/assets\/.*\.js/, (r) => (site.gone?.test(r.request().url()) && !(site.next && site.loads > 1) ? r.fulfill({ status: 404 }) : r.fallback()))
  await page.goto('/')
  return site
}
const grid = (page: Page) => page.locator('[data-day-col] .ev').first()

test('reloads into the new version when a part is gone', async ({ page }) => {
  const site = await visit(page, /EventEditor/)
  await grid(page).waitFor()
  site.next = true
  // Without a click: the part is fetched ahead of time, and that alone notices the update.
  await expect(page.getByText('Daymark was just updated')).toBeVisible({ timeout: 12_000 })
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeVisible()
  expect(site.loads).toBe(2)
})

test('reloads when the missing part was asked for', async ({ page }) => {
  const site = await visit(page, /EventEditor/)
  await grid(page).waitFor()
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'New event' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveCount(0)
  site.next = true
  await expect(page.getByText('Daymark was just updated')).toBeVisible({ timeout: 15_000 })
  expect(site.loads).toBe(2)
})

test('waits while an event is being filled in', async ({ page }) => {
  const site = await visit(page)
  await grid(page).waitFor()
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await page.getByRole('textbox', { name: 'Title' }).fill('Half written')
  site.gone = /./
  site.next = true
  await page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError')))
  await page.waitForTimeout(3000)
  expect(site.loads).toBe(1)
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Half written')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => site.loads, { timeout: 12_000 }).toBe(2)
  await expect(page.locator('[data-day-col] .ev', { hasText: 'Half written' }).first()).toBeVisible()
})

test('stays up, says so and recovers when a part fails without a new version', async ({ page }) => {
  const site = await visit(page, /YearView/)
  await grid(page).waitFor()
  await page.keyboard.press('y')
  await expect(page.getByText("Part of Daymark didn't load")).toBeVisible({ timeout: 10_000 })
  await expect(page.getByRole('button', { name: 'New', exact: false }).first()).toBeVisible()
  site.gone = null
  await expect(page.getByTestId('year')).toBeVisible({ timeout: 12_000 })
  expect(site.loads).toBe(1)
})

test('never reloads twice for the same version', async ({ page }) => {
  const site = await visit(page)
  await grid(page).waitFor()
  site.next = true
  const lose = () => page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError')))
  // The check finds a new version, but reloading still gives the old page.
  await page.route(/\/$/, (r) => (r.request().isNavigationRequest() ? (site.loads++, r.fulfill({ contentType: 'text/html', body: readFileSync('dist/index.html', 'utf8') })) : r.fallback()))
  await lose()
  await expect.poll(() => site.loads).toBe(2)
  await grid(page).waitFor()
  await lose()
  await page.waitForTimeout(3000)
  expect(site.loads).toBe(2)
})

test('an old page whose main files are gone tries again by itself', async ({ page }) => {
  const site = await visit(page, /assets/)
  await expect(page.getByText('Daymark is updating')).toBeVisible()
  site.next = true
  await expect(grid(page)).toBeVisible({ timeout: 12_000 })
})

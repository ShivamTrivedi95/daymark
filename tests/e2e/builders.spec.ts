import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { settled } from './settled'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

const LINK = 'https://calendar.example.com/team.ics'
const PROXY = 'https://proxy.example.com/'
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const stamp = (h: number) => {
  const d = new Date()
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}T${String(h).padStart(2, '0')}0000`
}
const feed = (...titles: string[]) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//EN', 'X-WR-CALNAME:Team fixtures', ...titles.flatMap((t, i) => ['BEGIN:VEVENT', `UID:f${i}`, `DTSTAMP:${stamp(1)}`, `DTSTART:${stamp(5 + i * 2)}`, `DTEND:${stamp(6 + i * 2)}`, `SUMMARY:${t}`, 'END:VEVENT']), 'END:VCALENDAR', ''].join('\r\n')
const open = { 'access-control-allow-origin': '*' }
const serve = (page: Page, body: () => string) => page.route(LINK, (r) => r.fulfill({ body: body(), contentType: 'text/calendar', headers: open }))

async function start(page: Page, path = '/') {
  await page.goto(path)
  await page.getByTestId('grid').locator('[data-day-col] button').first().waitFor()
  await settled(page)
}
async function follow(page: Page) {
  await start(page, `/#follow=${encodeURIComponent(LINK.replace('https', 'webcal'))}`)
  await page.getByRole('button', { name: 'Check link' }).click()
  await page.getByRole('button', { name: 'Follow', exact: true }).click()
  await expect(page.getByTestId('grid').getByText('Kick-off')).toBeVisible()
}
const event = (page: Page, name: string) => page.locator('[data-day-col] .ev', { hasText: name })

test.describe('following a calendar link', () => {
  test('follows, stays read-only, updates, and stops', async ({ page }) => {
    let titles = ['Kick-off', 'Review']
    await serve(page, () => feed(...titles))
    await follow(page)
    expect(page.url()).not.toContain('follow')

    // Dragging it does nothing; opening it offers no way to change it.
    const block = event(page, 'Kick-off')
    await block.scrollIntoViewIfNeeded()
    const before = (await block.boundingBox())!
    await page.mouse.move(before.x + 20, before.y + 20)
    await page.mouse.down()
    await page.mouse.move(before.x + 20, before.y + 120, { steps: 5 })
    await expect(page.locator('.ev-ghost')).toHaveCount(0)
    await page.mouse.up()
    await block.click()
    const panel = page.getByRole('dialog')
    await expect(panel.getByText('Followed, read-only')).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Edit' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    titles = ['Kick-off, moved', 'Review']
    await page.getByRole('button', { name: /options for Team fixtures|Team fixtures.*(options|menu)/i }).click()
    await expect(page.getByText(/Up to date, checked just now/)).toBeVisible()
    await page.getByRole('menuitem', { name: 'Check for changes' }).click()
    await expect(page.getByText('Team fixtures: 1 event updated')).toBeVisible()
    await expect(event(page, 'Kick-off, moved')).toBeVisible()

    await page.getByRole('button', { name: /options for Team fixtures|Team fixtures.*(options|menu)/i }).click()
    await page.getByRole('menuitem', { name: 'Stop following' }).click()
    await expect(event(page, 'Kick-off, moved')).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(event(page, 'Kick-off, moved')).toBeVisible()
  })

  test('says when a site blocks it, and goes through your proxy', async ({ page }) => {
    // A real server without the permission header, like most calendar hosts, so it's the browser itself that refuses.
    const host = createServer((_, res) => res.end(feed('Kick-off')))
    await new Promise<void>((done) => host.listen(0, done))
    const link = `http://localhost:${(host.address() as AddressInfo).port}/team.ics`
    let asked = ''
    await page.route(PROXY, (r) => ((asked = r.request().postData() ?? ''), r.fulfill({ body: feed('Kick-off'), headers: open })))
    await start(page, `/#follow=${encodeURIComponent(link)}`)
    await page.getByRole('button', { name: 'Check link' }).click()
    await expect(page.getByText('This site doesn’t let other web pages read its calendars.')).toBeVisible()
    expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations).toEqual([])
    await page.getByLabel('Proxy address').fill(PROXY)
    await page.getByRole('button', { name: 'Try it' }).click()
    await expect(page.getByText('Through your proxy')).toBeVisible()
    expect(asked).toBe(link)
    host.close()
    expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations).toEqual([])
  })
})

test('day names sit over their own columns on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await start(page)
  const off = await page.evaluate(() => {
    const left = (s: string) => [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect().left)
    const cols = left('[data-day-col]')
    return Math.max(...left('.wk-day:not([inert])').map((x, i) => Math.abs(x - cols[i])))
  })
  expect(off).toBeLessThan(1.5)
})

test.describe('the week view on its own', () => {
  const week = (page: Page) => page.getByRole('region', { name: 'Example week' })
  test.beforeEach(async ({ page }) => {
    await page.goto('/docs/')
    await week(page).locator('[data-day-col] .ev').first().waitFor()
  })
  const drag = async (page: Page, name: string, dy: number) => {
    const b = week(page).locator('[data-day-col] .ev', { hasText: name })
    const r = (await b.boundingBox())!
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
    await page.mouse.down()
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2 + dy, { steps: 6 })
    await page.mouse.up()
    return { from: r.y, to: (await b.first().boundingBox())!.y }
  }

  test('drags, but not what is read-only', async ({ page }) => {
    const moved = await drag(page, 'Design critique', 48)
    expect(moved.to - moved.from).toBeCloseTo(48, 0)
    const fixed = await drag(page, 'Launch', 48)
    expect(fixed.to).toBe(fixed.from)
  })
  test('moves with the keyboard and keeps focus, and deletes', async ({ page }) => {
    const e = week(page).locator('[data-day-col] .ev', { hasText: 'Lunch with Sam' })
    const y = (await e.boundingBox())!.y
    await e.focus()
    await page.keyboard.press('Alt+ArrowDown')
    await expect.poll(async () => (await e.boundingBox())!.y - y).toBeCloseTo(12, 0)
    await expect(e).toBeFocused()
    await page.keyboard.press('Delete')
    await expect(e).toHaveCount(0)
  })
  test('zooms and moves on its own, without the page', async ({ page }) => {
    const grid = page.getByRole('region', { name: 'Week with buttons' })
    await grid.scrollIntoViewIfNeeded()
    const first = await grid.locator('.wk-day:not([inert])').first().getAttribute('aria-label')
    await page.getByRole('button', { name: 'Later' }).click()
    await expect(grid.locator('.wk-day:not([inert])').first()).not.toHaveAttribute('aria-label', first!)
    const height = () => grid.locator('[data-hour]').first().evaluate((e) => e.getBoundingClientRect().height)
    const before = await height()
    await grid.hover()
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -100)
    await page.keyboard.up('Control')
    await expect.poll(height).toBeGreaterThan(before + 5)
  })
  for (const colorScheme of ['light', 'dark'] as const)
    test(`the guide is accessible in ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme })
      expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations).toEqual([])
    })
})

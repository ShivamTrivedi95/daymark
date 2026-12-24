import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { settled } from './settled'

async function open(page: Page, settings: Record<string, unknown> = {}) {
  await page.addInitScript((s) => {
    if (!localStorage.getItem('daymark:settings')) localStorage.setItem('daymark:settings', JSON.stringify({ mode: 'dark', firstDay: 1, hour12: true, ...s }))
  }, settings)
  await page.goto('/')
  await page.locator('[data-testid=grid] [data-day-col] button, [data-agenda-item], [data-testid=year] button').first().waitFor()
  await settled(page)
}
const grid = (page: Page) => page.getByTestId('grid')
const toast = (page: Page) => page.getByRole('status')
const standups = (page: Page) => grid(page).getByRole('button', { name: /^Standup/ })
const problems = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.length} × ${v.nodes[0]?.target}`)

test('changes this and later repeats, and undoes both halves at once', async ({ page }) => {
  await open(page)
  await expect(standups(page)).toHaveCount(5)
  await standups(page).nth(2).click()
  await page.keyboard.press('e')
  await page.getByRole('textbox', { name: 'Title' }).fill('Daily sync')
  await page.getByRole('radio', { name: 'This and later' }).click({ force: true })
  await page.getByRole('button', { name: 'Save' }).click()
  const renamed = grid(page).getByRole('button', { name: /^Daily sync/ })
  await expect(renamed).toHaveCount(3)
  await expect(standups(page)).toHaveCount(2)
  await page.keyboard.press('j')
  await expect(renamed).toHaveCount(5)
  await page.keyboard.press('k')
  await page.keyboard.press('z')
  await expect(standups(page)).toHaveCount(5)
  await expect(renamed).toHaveCount(0)
})

test('deletes this and later repeats', async ({ page }) => {
  await open(page)
  await expect(standups(page)).toHaveCount(5)
  await standups(page).nth(3).click()
  await page.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('menuitem', { name: 'Delete this and later events' }).click()
  await expect(standups(page)).toHaveCount(3)
  await page.keyboard.press('z')
  await expect(standups(page)).toHaveCount(5)
})

test('adds an event from one line, with its repeat and calendar', async ({ page }) => {
  await open(page)
  await page.keyboard.press('q')
  const input = page.getByRole('textbox', { name: 'Describe the event' })
  await expect(input).toBeFocused()
  await input.fill('Stretch every day 5am 30m #fit')
  const dialog = page.getByRole('dialog', { name: 'Quick add' })
  await expect(dialog).toContainText('Fitness')
  await expect(dialog).toContainText('Every day')
  await page.keyboard.press('Enter')
  await expect(toast(page)).toContainText('Created')
  await page.keyboard.press('j')
  await expect(grid(page).getByRole('button', { name: /^Stretch/ })).toHaveCount(7)
})

test('opens a quick event in the editor with Shift+Enter', async ({ page }) => {
  await open(page)
  await page.keyboard.press('q')
  await page.getByRole('textbox', { name: 'Describe the event' }).fill('Lunch with Sam fri 1pm 45m')
  await page.keyboard.press('Shift+Enter')
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Lunch with Sam')
  await expect(page.getByRole('dialog', { name: /new event/i })).toContainText('45 min')
})

test('finds an event in another week and opens it', async ({ page }) => {
  await open(page)
  await page.keyboard.press('j')
  await page.keyboard.press('j')
  await page.keyboard.press('/')
  await page.getByRole('combobox', { name: 'Search events' }).fill('onboarding')
  await expect(page.getByRole('option', { name: /Design review/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: /Design review/ })).toContainText('Room 2')
})

test('lists the days ahead, and opens an event from the list', async ({ page }) => {
  await open(page)
  await page.keyboard.press('a')
  const agenda = page.getByTestId('agenda')
  const read = agenda.getByRole('button', { name: /Read/ })
  await expect(read.first()).toBeVisible()
  const before = await read.count()
  await agenda.evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await expect.poll(() => read.count()).toBeGreaterThan(before)
  await agenda.evaluate((el) => el.scrollTo(0, 0))
  await read.first().click()
  await expect(page.getByRole('dialog', { name: /Read/ })).toBeVisible()
})

test('walks the year with the arrow keys and opens a day', async ({ page }) => {
  await open(page)
  await page.keyboard.press('y')
  const today = page.getByTestId('year').locator('[aria-current=date]')
  await expect(today).toHaveAttribute('data-level', /[1-4]/)
  await today.focus()
  const from = await today.getAttribute('data-day')
  await page.keyboard.press('ArrowUp')
  const to = await page.evaluate(() => (document.activeElement as HTMLElement).dataset.day!)
  // The first week of January has nothing above it.
  if (from!.slice(5) > '01-07') expect(Date.parse(from!) - Date.parse(to)).toBe(7 * 86_400_000)
  await page.keyboard.press('Enter')
  await expect(grid(page).locator('[data-day-col]')).toHaveCount(1)
})

test('opens the year at this month on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, { view: 'year' })
  await expect(page.getByTestId('year').locator('[aria-current=date]')).toBeInViewport()
})

test('shows a second time zone, and remembers it', async ({ page }) => {
  await open(page, { timeZone: 'Europe/London' })
  await page.keyboard.press(',')
  const zone = page.getByRole('dialog', { name: 'Settings' }).getByRole('combobox', { name: 'Second time zone' })
  // Picking the zone it already has must close the list too, not only a new one.
  for (let i = 0; i < 2; i++) {
    await zone.fill('tokyo')
    await page.getByRole('option', { name: /Tokyo/ }).first().click()
    await expect(page.getByRole('listbox')).toHaveCount(0)
    await expect(zone).toHaveValue('Tokyo (GMT+9)')
  }
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(grid(page)).toContainText('Tokyo')
  await page.reload()
  await expect(grid(page)).toContainText('Tokyo')
  await expect(grid(page)).toContainText('London')
})

test('keeps an event at its own zone’s time', async ({ page }) => {
  await open(page, { timeZone: 'Europe/London' })
  await page.keyboard.press('q')
  await page.getByRole('textbox', { name: 'Describe the event' }).fill('Tokyo call today 5am 30m')
  await page.keyboard.press('Shift+Enter')
  await page.getByRole('button', { name: 'Time zone' }).click()
  await page.getByRole('combobox', { name: /time zone/i }).fill('tokyo')
  await page.getByRole('option', { name: /Tokyo/ }).first().click()
  // 5 AM in Tokyo is the evening before in London.
  await expect(page.getByRole('dialog', { name: /new event/i })).toContainText(/in London/)
})

test('imports an Outlook CSV, and skips it the second time', async ({ page }) => {
  await open(page)
  for (const again of [false, true]) {
    await page.getByTestId('file-input').setInputFiles('tests/fixtures/outlook.csv')
    const dialog = page.getByRole('dialog', { name: /Import/ })
    await expect(dialog).toContainText('From Outlook')
    await expect(dialog).toContainText('2026-12-21')
    if (again) {
      await dialog.getByRole('radio', { name: /existing/ }).click({ force: true })
      await dialog.getByRole('button', { name: /Calendar$/ }).click()
      await page.getByRole('option', { name: /outlook/ }).click()
    }
    await dialog.getByRole('button', { name: /^Import \d+ event/ }).click()
    await expect(dialog).toHaveCount(0)
    await expect(toast(page)).toContainText(again ? /already|skipped|nothing new/i : 'Imported 3')
  }
})

test('rings a reminder when it’s due', async ({ page }) => {
  const at = new Date()
  at.setHours(10, 0, 0, 0)
  await page.clock.install({ time: at })
  await open(page, { defaultReminder: 10 })
  await page.keyboard.press('q')
  await page.getByRole('textbox', { name: 'Describe the event' }).fill('Call the bank today 10:30am 15m')
  await page.keyboard.press('Enter')
  await expect(toast(page)).toContainText('Created')
  await page.waitForTimeout(500)
  await page.clock.fastForward('19:00')
  await expect(page.getByText(/Call the bank · In/)).toHaveCount(0)
  await page.clock.fastForward('02:00')
  await expect(page.getByText(/Call the bank · In \d+ min/)).toBeVisible()
})

const SCREENS: [string, Record<string, unknown>, string | null, string | null][] = [
  ['agenda', { view: 'agenda' }, null, null],
  ['year', { view: 'year' }, null, null],
  ['two time zones', { secondZone: 'Asia/Tokyo' }, null, null],
  ['settings', { secondZone: 'Asia/Tokyo' }, ',', null],
  ['quick add', {}, 'q', 'Gym every tue 7am #fit'],
  ['search', {}, '/', 'ro'],
]
for (const mode of ['light', 'dark'])
  for (const [w, h] of [[1440, 900], [390, 844]] as const)
    test(`no accessibility problems in the new screens, ${mode}, ${w}px`, async ({ page }) => {
      test.setTimeout(60_000)
      await page.setViewportSize({ width: w, height: h })
      for (const [name, settings, key, text] of SCREENS) {
        await page.goto('/')
        await page.evaluate((s) => localStorage.setItem('daymark:settings', JSON.stringify(s)), { mode, firstDay: 1, hour12: true, ...settings })
        await open(page)
        if (key) {
          await page.keyboard.press(key)
          await page.getByRole('dialog').waitFor()
          if (text) await page.keyboard.type(text)
        }
        await page.waitForTimeout(500) // Text mid-fade reads as low contrast.
        expect(await problems(page), name).toEqual([])
      }
    })

for (const [w, h] of [[320, 640], [690, 840], [899, 700], [3840, 2160]] as const)
  for (const view of ['agenda', 'year'])
    test(`${view} fits ${w}×${h}`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h })
      await open(page, { view })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
      const box = page.getByTestId(view)
      expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    })

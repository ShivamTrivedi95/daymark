import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { settled } from './settled'

async function open(page: Page) {
  await page.addInitScript(() => localStorage.setItem('daymark:settings', JSON.stringify({ mode: 'dark', firstDay: 1, hour12: true })))
  await page.goto('/')
  await page.getByTestId('grid').locator('[data-day-col] button').first().waitFor()
  await settled(page)
}

/** The centre of a time slot in a day column: `day` 0–6, `hour` in the day. */
async function slot(page: Page, day: number, hour: number) {
  return page.evaluate(([d, h]) => {
    const col = document.querySelectorAll('[data-day-col]')[d].getBoundingClientRect()
    const grid = document.querySelector('[data-testid=grid]')!
    const hourPx = grid.scrollHeight / 24.6
    const top = document.querySelector('[data-day-col]')!.getBoundingClientRect().top
    return { x: col.left + col.width / 2, y: top + h * hourPx }
  }, [day, hour] as const)
}

const grid = (page: Page) => page.getByTestId('grid')
const toast = (page: Page) => page.getByRole('status')

test('draws, names and saves a new event, then undoes it', async ({ page }) => {
  await open(page)
  await grid(page).evaluate((el) => (el.scrollTop = 0))
  const a = await slot(page, 0, 1)
  const b = await slot(page, 0, 2.5)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(a.x, a.y + 20, { steps: 4 })
  await page.mouse.move(b.x, b.y, { steps: 6 })
  await page.mouse.up()
  const editor = page.getByRole('dialog', { name: /new event/i })
  await expect(editor).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused()
  await page.keyboard.type('Crit with design')
  await page.keyboard.press('Control+Enter')
  const block = grid(page).getByRole('button', { name: /^Crit with design/ })
  await expect(block).toHaveCount(1)
  await expect(toast(page)).toContainText('Created')
  await page.keyboard.press('z')
  await expect(block).toHaveCount(0)
})

test('moves an event by dragging, without opening it', async ({ page }) => {
  await open(page)
  const block = grid(page).getByRole('button', { name: /^Design review/ }).first()
  const box = (await block.boundingBox())!
  const to = await slot(page, 2, 15)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 10 })
  await page.mouse.up()
  await expect(toast(page)).toContainText('Moved')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const col = (await page.locator('[data-day-col]').nth(2).boundingBox())!
  // The block is redrawn in its new day, so ask until it's there.
  await expect.poll(async () => {
    const moved = await grid(page).getByRole('button', { name: /^Design review/ }).first().boundingBox()
    return moved ? Math.floor((moved.x + moved.width / 2 - col.x) / col.width) : null
  }).toBe(0)
})

test('edits a title in the editor', async ({ page }) => {
  await open(page)
  await grid(page).getByRole('button', { name: /^Design review/ }).first().click()
  await page.keyboard.press('e')
  const title = page.getByRole('textbox', { name: 'Title' })
  await expect(title).toBeFocused()
  await title.fill('Design review: v2')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(grid(page).getByRole('button', { name: /^Design review: v2/ })).toHaveCount(1)
})

test('deletes one repeat of a series, and brings it back', async ({ page }) => {
  await open(page)
  const standups = grid(page).getByRole('button', { name: /^Standup/ })
  const before = await standups.count()
  await standups.nth(1).click()
  await page.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('menuitem', { name: 'Delete this event' }).click()
  await expect(standups).toHaveCount(before - 1)
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect(standups).toHaveCount(before)
})

test('shows a month, and folds full days into "more"', async ({ page }) => {
  await open(page)
  await page.keyboard.press('m')
  await expect(page.locator('[data-month-item]').first()).toBeVisible()
  const more = page.getByRole('button', { name: /more on/ }).first()
  await more.click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('jumps to a typed date from ⌘K', async ({ page }) => {
  await open(page)
  await page.keyboard.press('Control+k')
  const input = page.getByRole('combobox', { name: /search commands/i })
  await expect(input).toBeFocused()
  await input.fill('25 dec')
  await expect(page.getByRole('option', { name: /Go to .*December 25/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-day-col][aria-label*="December 25"]')).toHaveCount(1)
})

test('runs a command from ⌘K', async ({ page }) => {
  await open(page)
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('combobox', { name: /search commands/i })).toBeFocused()
  await page.keyboard.type('month view')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-month-item]').first()).toBeVisible()
})

test('imports an Outlook file into a new calendar, and exports it again', async ({ page }) => {
  await open(page)
  await page.getByTestId('file-input').setInputFiles('tests/fixtures/outlook.ics')
  const dialog = page.getByRole('dialog', { name: /Import/ })
  await expect(dialog).toContainText('Outlook')
  await dialog.getByRole('button', { name: /^Import \d+ event/ }).click()
  await expect(toast(page)).toContainText('Imported')
  const cal = page.getByRole('checkbox').last()
  const name = await cal.getAttribute('aria-label') ?? (await cal.evaluate((el) => el.closest('label')?.textContent ?? ''))
  expect(name.length).toBeGreaterThan(0)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /options/ }).last().click()
  await page.getByRole('menuitem', { name: /Export/ }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.ics$/)
})

test('no accessibility problems in the editor and palette', async ({ page }) => {
  await open(page)
  await grid(page).getByRole('button', { name: /^Design review/ }).first().click()
  await page.keyboard.press('e')
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused()
  // Colours are measured once nothing is fading.
  const still = () => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
  await still()
  let r = await new AxeBuilder({ page }).include('[role=dialog]').analyze()
  expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([])
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('dialog').getByRole('combobox').or(page.getByRole('dialog').getByRole('textbox')).or(page.getByRole('dialog').getByRole('searchbox')).first()).toBeVisible()
  await still()
  r = await new AxeBuilder({ page }).include('[role=dialog]').analyze()
  expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([])
})

test.describe('the editor opens in the middle', () => {
  const editor = (page: Page) => page.getByRole('dialog', { name: /new event|^Edit/i })
  async function centred(page: Page) {
    await editor(page).getByRole('button', { name: 'Save' }).waitFor()
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
    const box = await editor(page).evaluate((d) => {
      const r = d.parentElement!.getBoundingClientRect()
      return { x: r.x + r.width / 2 - innerWidth / 2, y: r.y + r.height / 2 - innerHeight / 2, top: r.top, bottom: innerHeight - r.bottom }
    })
    expect(Math.abs(box.x)).toBeLessThan(8)
    expect(Math.abs(box.y)).toBeLessThan(2)
    expect(Math.min(box.top, box.bottom)).toBeGreaterThanOrEqual(0)
  }
  for (const height of [800, 460])
    test(`for a new event low in the day, on a ${height} px tall window`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height })
      await page.goto('/')
      await page.locator('[data-day-col] .ev').first().waitFor()
      await settled(page)
      const col = (await page.locator('[data-day-col]').last().boundingBox())!
      // The gap beside the events in the last column, near the bottom of the window.
      await page.mouse.click(col.x + col.width - 3, height - 12)
      await centred(page)
    })
  for (const view of ['week', 'month'])
    test(`on a double click in ${view} view, and gives focus back`, async ({ page }) => {
      await page.goto('/')
      await page.locator('[data-day-col] .ev').first().waitFor()
      await settled(page)
      if (view === 'month') await page.keyboard.press('m')
      const event = page.locator(view === 'month' ? '[data-month-item]' : '[data-day-col] .ev', { hasText: 'Standup' }).first()
      await event.dblclick()
      await centred(page)
      await expect(editor(page).getByRole('textbox', { name: 'Title' })).toHaveValue('Standup')
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      if (view === 'week') await expect(event).toBeFocused()
    })
  test('and still gives focus back on a slow device', async ({ page }) => {
    await open(page)
    const event = page.locator('[data-day-col] .ev', { hasText: 'Standup' }).first()
    await event.dblclick()
    await expect(editor(page).getByRole('textbox', { name: 'Title' })).toHaveValue('Standup')
    // Closing takes longer than the app expects it to.
    await page.addStyleTag({ content: '[data-exiting], [data-exiting] * { animation-duration: 1s !important; }' })
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(event).toBeFocused()
  })
  test('from the details, with E', async ({ page }) => {
    await page.goto('/')
    await page.locator('[data-day-col] .ev').first().waitFor()
    await settled(page)
    await page.locator('[data-day-col] .ev', { hasText: 'Standup' }).first().click()
    await page.getByRole('dialog', { name: 'Standup' }).waitFor()
    await page.keyboard.press('e')
    await centred(page)
    await expect(page.getByRole('dialog')).toHaveCount(1)
  })
})

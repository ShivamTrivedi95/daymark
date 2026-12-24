import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { settled } from './settled'

const PHONE = { width: 390, height: 844 }

async function open(page: Page, settings: Record<string, unknown> = {}, hash = '') {
  await page.addInitScript((s) => {
    if (!localStorage.getItem('daymark:settings')) localStorage.setItem('daymark:settings', JSON.stringify({ mode: 'light', firstDay: 1, hour12: true, ...s }))
  }, settings)
  await page.goto('/' + hash)
  await page.locator('[data-testid=grid] [data-day-col] button').first().waitFor()
  await settled(page)
}
const grid = (page: Page) => page.getByTestId('grid')
const toast = (page: Page) => page.getByRole('status')
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('daymark:settings')!))
const accent = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())
const hour = (page: Page) => page.evaluate(() => document.querySelector('[data-hour]')!.getBoundingClientRect().height)
/** Colours fade when a theme changes, so contrast is only worth checking once they've landed. */
const still = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity))
const problems = async (page: Page) => (await still(page), (await new AxeBuilder({ page }).analyze()).violations).map((v) => `${v.id}: ${v.nodes.length} × ${v.nodes[0]?.target}`)
const appearance = (page: Page) => page.getByRole('button', { name: 'Appearance' }).click()
const code = (page: Page) => page.getByLabel('Accent as a hex code')

/** Real touches, which Playwright can't send with more than one finger or a pause. */
async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  return (type: 'touchStart' | 'touchMove' | 'touchEnd', ...at: [number, number][]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) })
}

test.describe('themes', () => {
  test('makes a theme, keeps it, deletes it and brings it back', async ({ page }) => {
    await open(page)
    const before = await accent(page)
    await appearance(page)
    await page.getByRole('button', { name: 'Make it yours' }).click()
    await page.getByLabel('Theme name').fill('Harbour')
    await code(page).fill('#0a7d5a')
    await expect.poll(() => accent(page)).not.toBe(before)
    await expect.poll(async () => (await saved(page)).themes[0]?.name).toBe('Harbour')
    const mine = await accent(page)
    await page.reload()
    await expect.poll(() => accent(page)).toBe(mine)
    await appearance(page)
    await expect(page.getByRole('radio', { name: 'Harbour' })).toBeChecked()
    await page.getByRole('button', { name: 'Edit theme' }).click()
    await page.getByRole('button', { name: 'Delete this theme' }).click()
    await expect(page.getByRole('radio', { name: 'Harbour' })).toHaveCount(0)
    await expect.poll(() => accent(page)).toBe(before)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => accent(page)).toBe(mine)
  })

  test('moves an unreadable colour and says so', async ({ page }) => {
    await open(page)
    await appearance(page)
    await page.getByRole('button', { name: 'Make it yours' }).click()
    await code(page).fill('#ffee00')
    await expect(page.locator('#guard')).toContainText('#ffee00 is drawn as')
    await code(page).fill('banana')
    await expect(page.locator('#guard')).toContainText('looks like #')
    await code(page).fill('#ffee00')
    await page.waitForTimeout(400)
    expect(await problems(page)).toEqual([])
  })

  test('every control stays inside the panel', async ({ page }) => {
    await page.setViewportSize(PHONE)
    await open(page)
    await appearance(page)
    await page.getByRole('button', { name: 'Make it yours' }).click()
    await code(page).waitFor()
    const spill = await page.evaluate(() => {
      const panel = document.querySelector('#guard')!.getBoundingClientRect()
      return [...document.querySelectorAll('fieldset input')].filter((i) => i.getBoundingClientRect().right > panel.right + 1).length
    })
    expect(spill).toBe(0)
  })

  test('tries on a theme from a link, and keeps it only when asked', async ({ page }) => {
    const hash = '#theme=1-150-140-60-25-Sea%20glass'
    await open(page)
    const before = await accent(page)
    await page.goto('/' + hash)
    const offer = page.getByRole('dialog', { name: 'A shared theme' })
    await expect(offer).toContainText('Sea glass')
    await expect.poll(() => accent(page)).not.toBe(before)
    expect(await problems(page)).toEqual([])
    await offer.getByRole('button', { name: 'No thanks' }).click()
    await expect.poll(() => accent(page)).toBe(before)
    expect((await saved(page)).themes ?? []).toEqual([])
    await page.evaluate((h) => (location.hash = h), hash)
    await offer.getByRole('button', { name: 'Keep it' }).click()
    await expect(offer).toHaveCount(0)
    expect((await saved(page)).themes[0].name).toBe('Sea glass')
    const kept = await accent(page)
    expect(kept).not.toBe(before)
    await page.goto('/')
    await expect.poll(() => accent(page)).toBe(kept)
  })

  test('ignores a broken theme link', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await open(page, {}, '#theme=1-abc-%E0%A4%A')
    await page.waitForTimeout(500)
    await expect(page.getByRole('dialog', { name: 'A shared theme' })).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('downloads a theme that opens again as a file', async ({ page }) => {
    await open(page)
    await appearance(page)
    await page.getByRole('button', { name: 'Make it yours' }).click()
    await page.getByLabel('Theme name').fill('Harbour')
    await code(page).fill('#0a7d5a')
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download this theme' }).click()])
    expect(file.suggestedFilename()).toBe('harbour.daymark-theme.json')
    const text = await (await import('node:fs/promises')).readFile(await file.path(), 'utf8')
    await page.keyboard.press('Escape')
    await page.evaluate((t) => {
      const data = new DataTransfer()
      data.items.add(new File([t.replace('Harbour', 'From a friend')], 'x.daymark-theme.json', { type: 'application/json' }))
      for (const type of ['dragenter', 'dragover', 'drop']) document.querySelector('main')!.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }))
    }, text)
    await expect(page.getByRole('dialog', { name: 'A shared theme' })).toContainText('From a friend')
  })
})

test.describe('density and zoom', () => {
  test('density and text size change the page and are remembered', async ({ page }) => {
    await open(page, { zoom: { 1: 1, 3: 1, 7: 1.5 } })
    const normal = await hour(page)
    await appearance(page)
    await page.getByRole('radio', { name: 'Roomy' }).press('Space')
    await expect.poll(() => hour(page)).toBeGreaterThan(normal)
    await page.getByRole('radio', { name: 'Larger' }).press('Space')
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('20px')
    await page.reload()
    await grid(page).waitFor()
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('20px')
  })

  for (const [width, height] of [[320, 640], [390, 844], [768, 1024], [1024, 768], [1440, 900]])
    test(`larger text fits at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await open(page, { textSize: 1.25, density: 'roomy' })
      const out = await page.evaluate(() => ({
        sideways: document.documentElement.scrollWidth - innerWidth,
        off: [...document.querySelectorAll('header button, header h1')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1) }).length,
      }))
      expect(out).toEqual({ sideways: 0, off: 0 })
    })

  test('Ctrl and the wheel zoom around the pointer, remembered per view', async ({ page }) => {
    await open(page)
    const box = (await grid(page).boundingBox())!
    const y = box.y + 400
    const timeAt = () => page.evaluate((py) => { const c = document.querySelector('[data-day-col]')!.getBoundingClientRect(); return (py - c.top) / document.querySelector('[data-hour]')!.getBoundingClientRect().height }, y)
    await page.mouse.move(box.x + 300, y)
    const before = await hour(page)
    const zoomTo = (times: number) =>
      expect(async () => {
        await page.keyboard.down('Control')
        await page.mouse.wheel(0, -20)
        await page.keyboard.up('Control')
        expect(await hour(page)).toBeGreaterThan(before * times)
      }).toPass()
    // Zooming loads just after the page, and until then the wheel only scrolls: measure once it answers.
    await zoomTo(1.05)
    const at = await timeAt()
    await zoomTo(1.3)
    expect(Math.abs((await timeAt()) - at)).toBeLessThan(0.1)
    await expect.poll(async () => (await saved(page)).zoom?.[7]).toBeGreaterThan(1.2)
    const week = await hour(page)
    await page.keyboard.press('d')
    await expect(page.locator('[data-day-col]')).toHaveCount(1)
    expect(await hour(page)).toBeLessThan(week)
    await page.keyboard.press('w')
    await expect.poll(() => hour(page)).toBeCloseTo(week, 0)
  })

  test('plus, minus and 0 zoom from the keyboard', async ({ page }) => {
    await open(page)
    const normal = await hour(page)
    await page.keyboard.press('+')
    await expect.poll(() => hour(page)).toBeGreaterThan(normal * 1.2)
    await page.keyboard.press('0')
    await expect.poll(() => hour(page)).toBeCloseTo(normal, 0)
    await page.keyboard.press('-')
    await expect.poll(() => hour(page)).toBeLessThan(normal)
  })
})

test('finds free time, writes it out and starts an event in it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await open(page)
  await page.keyboard.press('f')
  const dialog = page.getByRole('dialog', { name: 'Find a free slot' })
  await expect(page.getByTestId('free-days').getByRole('checkbox').first()).toBeVisible()
  await expect(page.getByTestId('free-text')).toContainText('I’m free at these times')
  expect(await problems(page)).toEqual([])
  const text = await page.getByTestId('free-text').innerText()
  await page.getByTestId('free-days').getByRole('checkbox').first().click()
  await expect(page.getByTestId('free-text')).not.toHaveText(text)
  await dialog.getByRole('button', { name: 'Copy' }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('I’m free at these times')
  // Copying closes it.
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('f')
  await dialog.getByRole('button', { name: /^New event on/ }).first().click()
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused()
})

test('the craft meter measures the page and slows it down', async ({ page }) => {
  await open(page)
  await page.keyboard.press(',')
  await page.getByRole('switch', { name: /Craft meter/ }).press('Space')
  await page.keyboard.press('Escape')
  const meter = page.getByRole('complementary', { name: 'Craft meter' })
  await expect(meter).toContainText(/\d+\.\d ms/)
  expect(await problems(page)).toEqual([])
  await meter.getByRole('switch', { name: 'Slow motion' }).click()
  await page.evaluate(() => { document.querySelector('main')!.animate([{ opacity: 1 }, { opacity: 0.99 }], 3000).id = 'probe' })
  await expect.poll(() => page.evaluate(() => document.getAnimations().find((a) => a.id === 'probe')?.playbackRate)).toBeCloseTo(0.15)
  await meter.getByRole('button', { name: 'Hide the craft meter' }).click()
  await expect(meter).toHaveCount(0)
  expect(await page.evaluate(() => document.getAnimations().find((a) => a.id === 'probe')?.playbackRate)).toBe(1)
})

test.describe('touch', () => {
  test.use({ hasTouch: true, viewport: PHONE })

  test('a swipe turns to the next days, a scroll does not', async ({ page }) => {
    await open(page)
    const touch = await fingers(page)
    const first = () => page.locator('[data-day-col]').first().getAttribute('aria-label')
    const start = await first()
    await page.waitForTimeout(500)
    await touch('touchStart', [300, 500])
    for (let y = 480; y > 380; y -= 20) await touch('touchMove', [298, y])
    await touch('touchEnd')
    await page.waitForTimeout(300)
    expect(await first()).toBe(start)
    await touch('touchStart', [320, 500])
    for (let x = 300; x > 100; x -= 25) await touch('touchMove', [x, 502])
    await touch('touchEnd')
    await expect.poll(first).not.toBe(start)
  })

  test('two fingers zoom the hours', async ({ page }) => {
    await open(page)
    await page.waitForTimeout(500)
    const touch = await fingers(page)
    const before = await hour(page)
    await touch('touchStart', [200, 450], [200, 550])
    for (let d = 10; d <= 60; d += 10) await touch('touchMove', [200, 450 - d], [200, 550 + d])
    await touch('touchEnd')
    expect(await hour(page)).toBeGreaterThan(before * 1.4)
    await expect.poll(async () => (await saved(page)).zoom?.[3]).toBeGreaterThan(1.3)
  })

  test('holding an event shows grips that change its length', async ({ page }) => {
    await open(page)
    await page.waitForTimeout(500)
    const touch = await fingers(page)
    // Whatever day it is, three days ahead hold some event of an hour or so in view.
    const target = await page.evaluate(() => {
      const top = document.querySelector('[data-testid=grid]')!.getBoundingClientRect().top + 130
      const el = [...document.querySelectorAll<HTMLElement>('[data-day-col] .ev')].find((e) => { const r = e.getBoundingClientRect(); return r.top > top && r.bottom < innerHeight - 200 && r.height > 40 })!
      const r = el.getBoundingClientRect()
      return { key: el.closest('[data-key]')!.getAttribute('data-key')!, x: r.left + r.width / 2, y: r.top + 20, h: r.height }
    })
    await touch('touchStart', [target.x, target.y])
    await page.waitForTimeout(650)
    await touch('touchEnd')
    const grip = page.locator('[data-handle=bottom]')
    await expect(grip).toBeVisible()
    const g = (await grip.boundingBox())!
    const at: [number, number] = [g.x + g.width / 2, g.y + g.height / 2]
    await touch('touchStart', at)
    for (let d = 8; d <= 48; d += 8) await touch('touchMove', [at[0], at[1] + d])
    await touch('touchEnd')
    const choice = page.getByRole('menuitem', { name: /this event/i })
    await expect(choice.or(toast(page)).first()).toBeVisible()
    if (await choice.count()) await choice.first().click()
    await expect(toast(page)).toBeVisible()
  })

  test('pulling the sheet down closes it', async ({ page }) => {
    await open(page)
    await grid(page).locator('[data-day-col] .ev').first().click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await page.waitForTimeout(400)
    const box = (await page.locator('.popup').boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + 14)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + 180, { steps: 8 })
    await page.mouse.up()
    await expect(dialog).toHaveCount(0)
  })
})

test.describe('folding screens', () => {
  const W = 690
  const H = 840
  async function folded(page: Page, orientation: 'vertical' | 'horizontal') {
    await page.setViewportSize({ width: W, height: H })
    const cdp = await page.context().newCDPSession(page)
    const mid = (orientation === 'vertical' ? W : H) / 2
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false, displayFeature: { orientation, offset: mid - 10, maskLength: 20 } })
    await open(page)
    return mid
  }

  test('like a book: calendar on one page, agenda then details on the other', async ({ page }) => {
    const mid = await folded(page, 'vertical')
    const agenda = page.getByRole('region', { name: 'The next two weeks' })
    await expect(agenda).toBeVisible()
    const left = (await page.locator('main').boundingBox())!
    const right = (await agenda.boundingBox())!
    expect(left.x + left.width).toBeLessThanOrEqual(mid - 10)
    expect(right.x).toBeGreaterThanOrEqual(mid + 10)
    await grid(page).locator('[data-day-col] .ev').first().click()
    await expect(agenda).toHaveCount(0)
    const panel = (await page.locator('.fold-pane').boundingBox())!
    expect(panel.x).toBeGreaterThanOrEqual(mid + 10)
    await page.keyboard.press('Escape')
    await page.keyboard.press(',')
    const box = (await page.getByRole('dialog', { name: 'Settings' }).boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(mid - 10)
  })

  test('like a laptop: calendar above the fold, details below', async ({ page }) => {
    const mid = await folded(page, 'horizontal')
    const main = (await page.locator('main').boundingBox())!
    expect(main.y + main.height).toBeLessThanOrEqual(mid - 10)
    // One by keyboard: the first is early, behind the pinned header, and has to come out from under it.
    const event = grid(page).locator('[data-day-col] .ev').first()
    await event.focus()
    const head = (await page.locator('.wk-head').boundingBox())!
    expect((await event.boundingBox())!.y).toBeGreaterThanOrEqual(head.y + head.height)
    await page.keyboard.press('Enter')
    const panel = page.locator('.fold-pane')
    await expect(panel.getByRole('button', { name: 'Edit' })).toBeVisible()
    expect((await panel.boundingBox())!.y).toBeGreaterThanOrEqual(mid + 10)
  })
})

for (const mode of ['light', 'dark'])
  test(`the appearance panel is accessible on a phone in ${mode}`, async ({ page }) => {
    await page.setViewportSize(PHONE)
    await open(page, { mode })
    await appearance(page)
    await page.getByRole('radio', { name: 'Plum' }).waitFor()
    await page.waitForTimeout(400)
    expect(await problems(page)).toEqual([])
  })

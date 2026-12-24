import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { VERSIONS } from '../../src/versions'

async function check(page: Page, dialog: Locator) {
  await expect(dialog.getByRole('heading', { level: 3 })).toHaveCount(VERSIONS.length)
  await expect(dialog.getByRole('listitem').first()).toContainText(VERSIONS[0].number)
  await expect(dialog.getByText('You’re on this')).toHaveCount(1)
  await page.waitForTimeout(400)
  expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0)
  const { violations } = await new AxeBuilder({ page }).include('[role=dialog]').analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([])
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
}

for (const mode of ['light', 'dark'] as const)
  test(`the version history opens from the menu and the command menu: ${mode}`, async ({ page }) => {
    await page.addInitScript((m) => localStorage.setItem('daymark:settings', JSON.stringify({ mode: m })), mode)
    await page.goto('/')
    const dialog = page.getByRole('dialog', { name: 'Version history' })
    await page.getByRole('button', { name: 'Settings, import and export' }).click()
    await page.getByRole('menuitem', { name: 'Version history' }).click()
    await check(page, dialog)
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('combobox')).toBeFocused()
    await page.keyboard.type('version')
    await page.keyboard.press('Enter')
    await expect(dialog).toBeVisible()
    await page.setViewportSize({ width: 320, height: 640 })
    await check(page, dialog)
  })

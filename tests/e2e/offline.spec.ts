import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

/* Installed-app behaviour, against a small server of its own so a test can "publish" a new version. */

test.use({ serviceWorkers: 'allow' })

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }
let server: Server
let url: string
let release = ''

test.beforeEach(async () => {
  release = ''
  server = createServer((req, res) => {
    const path = normalize(new URL(req.url!, 'http://x').pathname)
    const file = /^[\\/]$/.test(path) ? 'index.html' : path
    try {
      let body: Buffer | string = readFileSync(join('dist', file))
      if (file.endsWith('sw.js')) body = body.toString().replace(/const CACHE = 'daymark-/, `$&${release}`)
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
})
test.afterEach(() => void (server.closeAllConnections(), server.close()))

async function install(page: Page) {
  await page.goto(url)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
}
const block = (page: Page) => page.getByTestId('grid').locator('[data-day-col] button').first()

test('opens and works with no connection', async ({ page, context }) => {
  await install(page)
  // The server goes away altogether, which offline emulation alone doesn't prove for a worker.
  server.closeAllConnections()
  server.close()
  await context.setOffline(true)
  await page.reload()
  await expect(block(page)).toBeVisible()
  await page.keyboard.press('q') // A part of the app this visit never loaded while online.
  await page.getByRole('textbox', { name: 'Describe the event' }).fill('Written on a train today 5am')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status')).toContainText('Created')
  await page.keyboard.press('y')
  await expect(page.getByTestId('year')).toBeVisible()
})

test('offers a new version, and only switches when asked', async ({ page }) => {
  await install(page)
  await page.reload()
  await block(page).waitFor()
  release = 'next-'
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update())
  await expect(page.getByText('A new version of Daymark is ready')).toBeVisible()
  expect(await page.evaluate(() => caches.keys())).toHaveLength(2)
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Reload' }).click()])
  await expect(block(page)).toBeVisible()
  await expect.poll(() => page.evaluate(() => caches.keys())).toEqual([expect.stringMatching(/^daymark-next-/)])
})

test('switches from every open tab, even when another one switched first', async ({ page, context }) => {
  await install(page)
  await page.reload()
  await block(page).waitFor()
  const other = await context.newPage()
  await other.goto(url)
  await block(other).waitFor()
  release = 'next-'
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update())
  for (const p of [page, other]) await expect(p.getByText('A new version of Daymark is ready')).toBeVisible()
  await Promise.all([other.waitForEvent('load'), other.getByRole('button', { name: 'Reload' }).click()])
  await expect(block(other)).toBeVisible()
  // This tab isn't reloaded under you, but its button still works.
  await expect(page.getByText('A new version of Daymark is ready')).toBeVisible()
  await Promise.all([page.waitForEvent('load', { timeout: 5000 }), page.getByRole('button', { name: 'Reload' }).click()])
  await expect(block(page)).toBeVisible()
})

test('takes a calendar shared from another app', async ({ page }) => {
  await install(page)
  const ics = readFileSync('tests/fixtures/google.ics', 'utf8')
  await page.evaluate((text) => {
    const form = Object.assign(document.createElement('form'), { method: 'post', action: './share', enctype: 'multipart/form-data' })
    const input = Object.assign(document.createElement('input'), { type: 'file', name: 'file' })
    const files = new DataTransfer()
    files.items.add(new File([text], 'Été.ics', { type: 'text/calendar' }))
    input.files = files.files
    form.append(input)
    document.body.append(form)
    form.submit()
  }, ics)
  await expect(page.getByRole('dialog', { name: /Import/ })).toContainText('Google')
  expect(new URL(page.url()).search).toBe('')
})

test('is installable', async ({ page }) => {
  await page.goto(url)
  const m = await page.evaluate(async () => {
    const href = document.querySelector<HTMLLinkElement>('link[rel=manifest]')!.href
    const json = await (await fetch(href)).json()
    const icons = await Promise.all(json.icons.map(async (i: { src: string }) => (await fetch(new URL(i.src, href))).ok))
    return { ...json, icons }
  })
  expect(m.display).toBe('standalone')
  expect(m.icons).not.toContain(false)
  expect(m.file_handlers[0].accept['text/calendar']).toContain('.ics')
})

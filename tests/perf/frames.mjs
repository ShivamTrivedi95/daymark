// Frame-time harness. Run against the production build:
//   npm run build && npm run preview -- --port 4320   (in another terminal)
//   npm run perf [-- <events> <cpu-throttle>]
// Opens a throwaway "stress" database with N events in this week (default 2,000), then measures
// frame times, long tasks and input delay while scrolling, moving between weeks and switching themes.
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const events = Number(process.argv[2] ?? 2000)
const throttle = Number(process.argv[3] ?? 1)
const budgets = JSON.parse(readFileSync(new URL('./budgets.json', import.meta.url), 'utf8'))
const url = process.env.DAYMARK_URL ?? 'http://localhost:4320/'

const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const cdp = await page.context().newCDPSession(page)
await page.addInitScript(() => {
  const log = { frames: [], tasks: [], inputs: [] }
  window.__perf = log
  new PerformanceObserver((l) => log.tasks.push(...l.getEntries().map((e) => e.duration))).observe({ type: 'longtask', buffered: true })
  new PerformanceObserver((l) => log.inputs.push(...l.getEntries().filter((e) => e.interactionId).map((e) => e.duration))).observe({ type: 'event', durationThreshold: 16 })
  let last = 0
  const step = (t) => (last && log.frames.push(t - last), (last = t), requestAnimationFrame(step))
  requestAnimationFrame(step)
})
await page.goto(`${url}?stress=${events}`)
await page.waitForSelector('[data-testid=grid] [data-day-col] button')
const dataReady = await page.evaluate(() => performance.getEntriesByName('daymark:data-ready')[0]?.startTime ?? -1)
const blocks = await page.locator('[data-testid=grid] [data-day-col] button').count()
await page.waitForTimeout(1500)
await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle })

const results = []
async function measure(name, run) {
  await page.evaluate(() => Object.values(window.__perf).forEach((a) => (a.length = 0)))
  await run()
  await page.waitForTimeout(150)
  const { frames, tasks, inputs } = await page.evaluate(() => window.__perf)
  const sorted = [...frames].sort((a, b) => a - b)
  const at = (q) => +sorted[Math.floor((sorted.length - 1) * q)].toFixed(1)
  const r = {
    name, fps: Math.round(1000 / (frames.reduce((a, b) => a + b, 0) / frames.length)),
    frameP95: at(0.95), frameMax: at(1), longTasks: tasks.length, worstTask: Math.round(Math.max(0, ...tasks)), worstInput: Math.round(Math.max(0, ...inputs)),
  }
  results.push(r)
  console.log(JSON.stringify(r))
}

await measure('idle, now line and clock', () => page.waitForTimeout(3000))
await measure('scrolling the day fast', async () => {
  await page.mouse.move(800, 500)
  for (let i = 0; i < 60; i++) { await page.mouse.wheel(0, i % 20 < 10 ? 400 : -400); await page.waitForTimeout(30) }
})
await measure('moving between weeks (J/K)', async () => {
  for (let i = 0; i < 8; i++) { await page.keyboard.press(i < 4 ? 'j' : 'k'); await page.waitForTimeout(350) }
})
await measure('switching views (D, X, W)', async () => {
  for (const k of ['d', 'x', 'w', 'd', 'w']) { await page.keyboard.press(k); await page.waitForTimeout(350) }
})
// Heavier than a frame allows, so it has a budget of its own: one press, one short wait.
await measure('opening the month', async () => { await page.keyboard.press('m'); await page.waitForTimeout(1500) })
await page.keyboard.press('w')
await page.waitForTimeout(3000)
// Fast is no use in the wrong place: every event has to be inside its own day.
const outside = await page.evaluate(() => [...document.querySelectorAll('[data-day-col] .ev')].filter((e) => e.getBoundingClientRect().right > e.closest('[data-day-col]').getBoundingClientRect().right + 0.5).length)
await browser.close()

console.log(`\n${events} events, ${blocks} blocks drawn, data ready at ${Math.round(dataReady)} ms, CPU ×${throttle}`)
const fails = []
if (outside) fails.push(`${outside} events drawn outside their day`)
if (dataReady > budgets.dataReadyMs) fails.push(`data ready ${Math.round(dataReady)} ms > ${budgets.dataReadyMs}`)
for (const r of results) {
  if (r.name === 'opening the month') {
    if (r.worstTask > budgets.monthTaskMs) fails.push(`${r.name}: held the page up for ${r.worstTask} ms > ${budgets.monthTaskMs}`)
    continue
  }
  if (r.frameP95 > budgets.frameP95) fails.push(`${r.name}: p95 frame ${r.frameP95} ms > ${budgets.frameP95}`)
  if (r.longTasks > budgets.longTasksOver50ms) fails.push(`${r.name}: ${r.longTasks} long tasks (worst ${r.worstTask} ms)`)
  if (r.worstInput > budgets.worstInputMs) fails.push(`${r.name}: input took ${r.worstInput} ms > ${budgets.worstInputMs}`)
}
if (fails.length) { console.log('\nOver budget:\n- ' + fails.join('\n- ')); process.exitCode = 1 }
else console.log('All within budget.')

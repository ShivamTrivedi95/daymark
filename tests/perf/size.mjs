// Bundle budget. Run after `npm run build`. Counts what a first visit downloads, gzipped.
// The Temporal polyfill chunk is listed apart: browsers with built-in Temporal never fetch it.
import { readFileSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const budgets = JSON.parse(readFileSync(new URL('./budgets.json', import.meta.url), 'utf8'))
const dir = new URL('../../dist/assets/', import.meta.url)
const html = readFileSync(new URL('../../dist/index.html', import.meta.url), 'utf8')
const kb = (f) => gzipSync(readFileSync(new URL(f, dir))).length / 1024
const files = readdirSync(dir)
const rows = files.filter((f) => /\.(js|css)$/.test(f)).map((f) => ({ f, kb: kb(f), polyfill: /temporal|polyfill|index-[^.]*\.js$/.test(f) && !html.includes(f) }))
let js = 0, css = 0
for (const r of rows) {
  const lazy = r.f.endsWith('.js') && !html.includes(r.f)
  console.log(`${r.kb.toFixed(1).padStart(7)} KB  ${r.f}${lazy ? '  (loaded only when needed)' : ''}`)
  if (r.f.endsWith('.css')) css += r.kb
  else if (!lazy) js += r.kb
}
console.log(`\nFirst visit: ${js.toFixed(1)} KB JavaScript, ${css.toFixed(1)} KB CSS (gzipped)`)
const fails = []
if (js > budgets.initialJsGzipKB) fails.push(`JavaScript ${js.toFixed(1)} KB > ${budgets.initialJsGzipKB} KB`)
if (css > budgets.cssGzipKB) fails.push(`CSS ${css.toFixed(1)} KB > ${budgets.cssGzipKB} KB`)
if (fails.length) { console.log('Over budget: ' + fails.join(', ')); process.exitCode = 1 } else console.log('Within budget.')

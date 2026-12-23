/*
  Builds the installable week view from the same files Daymark uses:
  - packages/week/dist: the npm package (compiled, with types and one stylesheet)
  - dist/r: the shadcn registry item (the source itself, to own and change) and the package as a .tgz,
    both served by the site, so nothing has to be on npm to be installed.
*/
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, posix, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import babel from '@rolldown/plugin-babel'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import { build } from 'vite'

const root = resolve(import.meta.dirname, '../..')
const here = import.meta.dirname
const out = resolve(here, 'dist')
const site = 'https://shivamtrivedi95.github.io/daymark'
const read = (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
const TEMPORAL = resolve(root, 'src/lib/temporal.ts')
const STATIC = resolve(here, 'src/temporal.ts')

/** Every file `entry` needs, following relative imports. */
function closure(entry, extensions, seen = new Set()) {
  if (seen.has(entry)) return seen
  seen.add(entry)
  for (const [, from] of read(entry).matchAll(/(?:from|import)\s*\(?\s*'(\.[^']+)'/g)) {
    let target = [from, ...extensions.map((x) => from + x)].map((f) => resolve(dirname(entry), f)).find((f) => /\.\w+$/.test(f) && existsSync(f))
    if (!target) throw new Error(`${entry}: can't find ${from}`)
    if (target === TEMPORAL) target = STATIC
    closure(target, extensions, seen)
  }
  return seen
}

/* ---- The npm package */
rmSync(out, { recursive: true, force: true })
await build({
  configFile: false,
  root,
  logLevel: 'warn',
  publicDir: false,
  plugins: [
    { name: 'static-temporal', enforce: 'pre', async resolveId(id, from) { if (from && /lib\/temporal$/.test(id)) return STATIC } },
    react(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
  build: {
    outDir: out,
    minify: false,
    lib: { entry: resolve(here, 'src/index.tsx'), formats: ['es'], fileName: 'index' },
    rolldownOptions: { external: [/^react($|\/)/, /^react-dom($|\/)/, 'temporal-polyfill'], output: { banner: "'use client'", chunkFileNames: '[name].js' } },
  },
})

const types = resolve(out, 'all-types')
execFileSync(process.execPath, [resolve(root, 'node_modules/typescript/bin/tsc'), '-p', here, '--noEmit', 'false', '--declaration', '--emitDeclarationOnly', '--outDir', types], { stdio: 'inherit' })
for (const f of closure(resolve(types, 'packages/week/src/index.d.ts'), ['.d.ts'])) {
  const to = resolve(out, 'types', relative(types, f))
  mkdirSync(dirname(to), { recursive: true })
  renameSync(f, to)
}
rmSync(types, { recursive: true, force: true })

const { createTheme } = await import(pathToFileURL(resolve(out, 'index.js')))
const theme = Object.entries(createTheme()).map(([k, v]) => `  ${k}: ${v};`).join('\n').trimStart()
const css = `${read(resolve(here, 'src/style.css')).replace('/* THEME */', theme)}\n${read(resolve(root, 'src/ui/week.css'))}`
writeFileSync(resolve(out, 'style.css'), css)
copyFileSync(resolve(root, 'LICENSE'), resolve(here, 'LICENSE'))

/* ---- The registry item: the same sources, moved into one folder */
const place = (f) => (f === STATIC ? 'grid/lib/temporal.ts' : f.startsWith(resolve(here, 'src')) ? relative(resolve(here, 'src'), f) : `grid/${relative(resolve(root, 'src'), f)}`).replaceAll('\\', '/')
const files = [...closure(resolve(here, 'src/index.tsx'), ['.ts', '.tsx'])].map((f) => {
  const path = place(f)
  let content = read(f).replace(/'((?:\.\.\/)+)src\//g, () => `'./${posix.relative(posix.dirname(path), 'grid')}/`)
  if (path === 'index.tsx') content = `'use client'\n\nimport './week-view.css'\n${content}`
  return { path, content }
})
files.push({ path: 'week-view.css', content: css })
const { version, description, dependencies } = JSON.parse(read(resolve(here, 'package.json')))
const item = {
  $schema: 'https://ui.shadcn.com/schema/registry-item.json',
  name: 'week-view',
  type: 'registry:component',
  title: 'Week view',
  description,
  dependencies: Object.entries(dependencies).map(([k, v]) => `${k}@${v}`),
  files: files.map(({ path, content }) => ({ path: `week-view/${path}`, type: 'registry:component', target: `components/week-view/${path}`, content })),
  docs: `Give its parent a height, then: import { WeekView } from '@/components/week-view'. Guide: ${site}/docs/`,
}
const served = resolve(root, 'dist/r')
mkdirSync(served, { recursive: true })
writeFileSync(resolve(served, 'week-view.json'), JSON.stringify(item, null, 2))
const { files: _, docs: __, $schema: ___, ...entry } = item
writeFileSync(resolve(served, 'registry.json'), JSON.stringify({ $schema: 'https://ui.shadcn.com/schema/registry.json', name: 'daymark', homepage: `${site}/docs/`, items: [{ ...entry, files: item.files.map(({ path, type, target }) => ({ path, type, target })) }] }, null, 2))

const npm = process.env.npm_execpath
const pack = ['pack', '--silent', '--pack-destination', served]
if (npm) execFileSync(process.execPath, [npm, ...pack], { cwd: here })
else execFileSync('npm', pack, { cwd: here, shell: true })
renameSync(resolve(served, `daymark-week-${version}.tgz`), resolve(served, 'daymark-week.tgz'))
console.log(`Week view ${version}: package, registry item (${files.length} files) and .tgz`)

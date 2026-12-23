import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

/**
 * Writes sw.js after the bundle, with the list of files it stores and a version that changes whenever any
 * of them does. Only the Latin font is stored up front; the others are kept when a page first needs them.
 */
export function offline(publicFiles: string[]): Plugin {
  return {
    name: 'daymark-offline',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const built = Object.keys(bundle).filter((f) => /\.(js|css)$/.test(f) || /inter-latin-wght-normal.*\.woff2$/.test(f))
        const sw = readFileSync('build/sw.js', 'utf8')
        const files = ['./', ...publicFiles, ...built].sort()
        const hash = createHash('sha256').update(sw).update(readFileSync('index.html')).update(files.join('\n'))
        for (const f of publicFiles) hash.update(readFileSync(`public/${f}`))
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw.replace('__VERSION__', hash.digest('hex').slice(0, 10)).replace('__FILES__', JSON.stringify(files)) })
      },
    },
  }
}

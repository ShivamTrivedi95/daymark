import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { VERSIONS } from '../src/versions'

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

it('the version people see is the version of the package', () => expect(VERSIONS[0].number).toBe(JSON.parse(read('package.json')).version))
it('the README lists every version', () => {
  const listed = [...read('README.md').matchAll(/^\| (\d+\.\d+\.\d+) \|/gm)].map((m) => m[1])
  expect(listed).toEqual(VERSIONS.map((v) => v.number))
})

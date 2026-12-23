import { describe, expect, it } from 'vitest'
import { contrast, fromHex, hex, toGamut, toLinearRgb } from '../src/theme/color'
import { buildTheme, type Mode } from '../src/theme/engine'
import { PRESETS } from '../src/theme/presets'

const modes: Mode[] = ['light', 'dark']

describe('colour maths', () => {
  it('round-trips hex through OKLCH', () => {
    for (const h of ['#000000', '#ffffff', '#1f55e6', '#ff6b85', '#7f7f7f', '#00ff00']) expect(hex(fromHex(h)!)).toBe(h)
  })
  it('maps out-of-gamut colours into sRGB without changing hue', () => {
    const g = toGamut({ l: 0.7, c: 0.4, h: 150 })
    expect(g.h).toBe(150)
    expect(toLinearRgb(g).every((v) => v >= -1e-4 && v <= 1 + 1e-4)).toBe(true)
  })
  it('measures black on white as 21:1', () => {
    expect(contrast({ l: 0, c: 0, h: 0 }, { l: 1, c: 0, h: 0 })).toBeCloseTo(21, 1)
  })
})

describe('themes', () => {
  for (const p of PRESETS)
    for (const mode of modes)
      for (const highContrast of [false, true])
        it(`${p.name} ${mode}${highContrast ? ' high contrast' : ''} meets every contrast minimum`, () => {
          const t = buildTheme({ mode, accent: p.accent, neutral: p.neutral, highContrast })
          for (const r of t.meta.report) expect(r.ratio, r.pair).toBeGreaterThanOrEqual(r.min)
        })

  it('stays readable for any accent a person can pick', () => {
    for (let h = 0; h < 360; h += 7)
      for (const c of [0, 0.08, 0.2, 0.37])
        for (const mode of modes) {
          const t = buildTheme({ mode, accent: { h, c }, neutral: { h: (h * 3) % 360, c: 0.05 } })
          for (const r of t.meta.report) expect(r.ratio, `${mode} ${h} ${c} ${r.pair}`).toBeGreaterThanOrEqual(r.min)
        }
  })

  it('reads on the colours actually written to the page, rounded to what a screen shows', () => {
    const parse = (v: string) => { const [l, c, h] = v.match(/[\d.]+/g)!.map(Number); return { l: l / 100, c, h } }
    const pairs = [['accent-fg', 'accent'], ['accent-text', 'bg'], ['muted', 'hover'], ['subtle', 'sunken'], ['danger', 'raised']]
    for (let h = 0; h < 360; h += 9)
      for (const c of [0.04, 0.14, 0.25])
        for (const mode of modes) {
          const { vars } = buildTheme({ mode, accent: { h, c }, neutral: { h, c: 0.03 } })
          for (const [a, b] of pairs) expect(contrast(parse(vars[a]), parse(vars[b])), `${mode} ${h} ${c} ${a} on ${b}`).toBeGreaterThanOrEqual(4.5)
        }
  })
})

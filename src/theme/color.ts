/*
  Colour maths in OKLCH. Lightness steps look even to the eye, so a whole theme can be generated
  from a hue and a chroma. Every colour is mapped into sRGB before use, and text contrast is measured
  with the WCAG 2 formula, the one browsers and axe check.
*/

export type Oklch = { l: number; c: number; h: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Linear-light sRGB channels. Values outside 0..1 mean the colour is out of gamut. */
export function toLinearRgb({ l, c, h }: Oklch): [number, number, number] {
  const hr = (h * Math.PI) / 180
  const a = c * Math.cos(hr)
  const b = c * Math.sin(hr)
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ]
}

const inGamut = (rgb: number[]) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4)

/** Keeps lightness and hue, and lowers chroma until the colour fits in sRGB. */
export function toGamut(color: Oklch): Oklch {
  const l = clamp(color.l, 0, 1)
  if (inGamut(toLinearRgb({ ...color, l }))) return { ...color, l }
  let lo = 0
  let hi = color.c
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2
    if (inGamut(toLinearRgb({ l, c: mid, h: color.h }))) lo = mid
    else hi = mid
  }
  return { l, c: lo, h: color.h }
}

const encode = (v: number) => Math.round((v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055) * 255)
const decode = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
/** The colour with the decimals css() keeps. */
function written(color: Oklch): Oklch {
  const g = toGamut(color)
  return { l: Number(g.l.toFixed(4)), c: Number(g.c.toFixed(4)), h: Number(g.h.toFixed(1)) }
}
/** The 0–255 channels a screen is sent. */
const bytes = (color: Oklch) => toLinearRgb(written(color)).map((v) => encode(clamp(v, 0, 1)))

/** Measured on the colour as written and then shown in whole-number channels: rounding alone can turn 4.50 into 4.48. */
export function luminance(color: Oklch): number {
  const [r, g, b] = bytes(color).map(decode)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a: Oklch, b: Oklch): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/**
 * Moves the foreground's lightness away from the background until the pair reaches `min`.
 * Hue and as much chroma as fits are kept, so a nudged colour still looks like the one picked.
 */
export function ensureContrast(fg: Oklch, bg: Oklch, min: number): Oklch {
  // A hair over, as browsers may round the last digit differently.
  const enough = min + 0.02
  if (contrast(fg, bg) >= enough) return toGamut(fg)
  const towardsDark = luminance(bg) > 0.18
  const target = towardsDark ? 0 : 1
  let lo = fg.l
  let hi = target
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (contrast(toGamut({ ...fg, l: mid }), bg) >= enough) hi = mid
    else lo = mid
  }
  return toGamut({ ...fg, l: hi })
}

export function css({ l, c, h }: Oklch): string {
  const g = written({ l, c, h })
  return `oklch(${(g.l * 100).toFixed(2)}% ${g.c.toFixed(4)} ${g.h.toFixed(1)})`
}

/** sRGB hex, for places that can't take oklch() yet (the theme-color meta tag, exported themes). */
export function hex(color: Oklch): string {
  return '#' + bytes(color).map((v) => v.toString(16).padStart(2, '0')).join('')
}

/** Reads a #rrggbb colour into OKLCH, so people can type or paste the colour they know. */
export function fromHex(input: string): Oklch | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(input.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(decode)
  const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_
  const C = Math.hypot(A, B)
  const H = ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360
  return { l: L, c: C, h: C < 1e-4 ? 0 : H }
}

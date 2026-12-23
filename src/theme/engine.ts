import { contrast, css, ensureContrast, hex, type Oklch } from './color'

/*
  A whole theme from four numbers: the accent's hue and chroma, and the neutral's hue and chroma.
  Lightness steps are fixed per mode so every theme has the same rhythm; only colour changes.
  Every text pair is checked against WCAG and nudged if it falls short, so no setting a person picks
  can make the calendar unreadable.
*/

export type Mode = 'light' | 'dark'
export type ThemeInput = {
  mode: Mode
  accent: { h: number; c: number }
  neutral: { h: number; c: number }
  highContrast?: boolean
}

/** Event colours people choose per calendar. Hues are spaced so neighbours never look alike. */
export const EVENT_HUES = {
  blue: 255,
  indigo: 278,
  violet: 305,
  pink: 350,
  red: 22,
  orange: 50,
  amber: 78,
  lime: 125,
  green: 155,
  teal: 190,
  cyan: 220,
  graphite: -1,
} as const
export type EventColor = keyof typeof EVENT_HUES
export const EVENT_COLORS = Object.keys(EVENT_HUES) as EventColor[]

/** Minimum WCAG contrast for each kind of text. Body text gets more than the AA floor. */
export const MIN = { body: 7, normal: 4.5, large: 3 }

type Steps = {
  bg: number
  surface: number
  raised: number
  sunken: number
  hover: number
  line: number
  lineStrong: number
  fg: number
  muted: number
  subtle: number
}

const STEPS: Record<Mode, Steps> = {
  light: { bg: 0.992, surface: 0.975, raised: 1, sunken: 0.968, hover: 0.955, line: 0.92, lineStrong: 0.86, fg: 0.21, muted: 0.47, subtle: 0.6 },
  dark: { bg: 0.165, surface: 0.185, raised: 0.225, sunken: 0.148, hover: 0.25, line: 0.265, lineStrong: 0.33, fg: 0.955, muted: 0.74, subtle: 0.6 },
}

export type Theme = { vars: Record<string, string>; meta: { themeColor: string; /** The accent as drawn, after the contrast guard. */ accent: string; report: ContrastReport[] } }
export type ContrastReport = { pair: string; ratio: number; min: number }

export function buildTheme(input: ThemeInput): Theme {
  const { mode } = input
  const s = STEPS[mode]
  const dark = mode === 'dark'
  // Neutrals carry only a hint of the tint; more than 0.03 chroma reads as coloured paper.
  const nc = Math.min(input.neutral.c, 0.03)
  const n = (l: number, cScale = 1): Oklch => ({ l, c: nc * cScale, h: input.neutral.h })

  const bg = n(s.bg)
  const surface = n(s.surface)
  const raised = n(s.raised, 0.6)
  const hc = input.highContrast ?? false
  const fg = ensureContrast(n(s.fg, 1.2), bg, hc ? 12 : MIN.body)
  const muted = [bg, surface, n(s.sunken), n(s.hover)].reduce((acc, under) => ensureContrast(acc, under, hc ? MIN.body : MIN.normal), n(s.muted, 1.4))
  // "Subtle" is the quietest text: hour labels, other months' days. Still small text, so still AA.
  // Checked against every surface it can sit on: page, sidebar and the shaded off-hours.
  const onAll = (c: Oklch, min: number) => [bg, surface, n(s.sunken)].reduce((acc, under) => ensureContrast(acc, under, min), c)
  const subtle = onAll(n(s.subtle, 1.4), hc ? MIN.body : MIN.normal)
  const line = n(hc ? s.lineStrong : s.line)
  const lineStrong = n(hc ? (dark ? 0.45 : 0.7) : s.lineStrong)

  const ac = Math.min(input.accent.c, 0.25)
  const accentBase: Oklch = { l: dark ? 0.7 : 0.55, c: ac, h: input.accent.h }
  // The accent fills buttons and today's date, so its text must read on it in both modes.
  const accentFgGuess: Oklch = dark ? { l: 0.18, c: 0.03, h: input.accent.h } : { l: 0.995, c: 0, h: 0 }
  const accent = ensureContrast(accentBase, accentFgGuess, MIN.normal)
  const accentFg = ensureContrast(accentFgGuess, accent, MIN.normal)
  const accentText = ensureContrast({ ...accentBase, l: dark ? 0.78 : 0.5 }, bg, MIN.normal)
  const accentSoft: Oklch = { l: dark ? 0.3 : 0.94, c: Math.min(ac, dark ? 0.08 : 0.05), h: input.accent.h }
  const focus = ensureContrast({ ...accentBase, c: Math.max(ac, 0.12) }, bg, MIN.large)
  const now = ensureContrast({ l: dark ? 0.68 : 0.6, c: 0.2, h: 25 }, bg, MIN.large)
  const danger = ensureContrast({ l: dark ? 0.72 : 0.52, c: 0.19, h: 25 }, raised, MIN.normal)

  const vars: Record<string, string> = {
    bg: css(bg),
    surface: css(surface),
    raised: css(raised),
    sunken: css(n(s.sunken)),
    hover: css(n(s.hover)),
    line: css(line),
    'line-strong': css(lineStrong),
    fg: css(fg),
    muted: css(muted),
    subtle: css(subtle),
    accent: css(accent),
    'accent-fg': css(accentFg),
    'accent-text': css(accentText),
    'accent-soft': css(accentSoft),
    focus: css(focus),
    now: css(now),
    danger: css(danger),
    shadow: dark ? '0% 0 0 / 0.55' : `${(s.fg * 100).toFixed(0)}% 0.02 ${input.neutral.h} / 0.14`,
  }

  const report: ContrastReport[] = [
    { pair: 'fg on bg', ratio: contrast(fg, bg), min: MIN.body },
    { pair: 'muted on surface', ratio: contrast(muted, surface), min: MIN.normal },
    { pair: 'subtle on bg', ratio: contrast(subtle, bg), min: MIN.normal }, { pair: 'subtle on sunken', ratio: contrast(subtle, n(s.sunken)), min: MIN.normal }, { pair: 'subtle on surface', ratio: contrast(subtle, surface), min: MIN.normal }, { pair: 'muted on hover', ratio: contrast(muted, n(s.hover)), min: MIN.normal },
    { pair: 'accent-fg on accent', ratio: contrast(accentFg, accent), min: MIN.normal },
    { pair: 'accent-text on bg', ratio: contrast(accentText, bg), min: MIN.normal },
  ]

  for (const name of EVENT_COLORS) {
    const e = eventColor(name, mode, input.neutral.h, raised)
    vars[`ev-${name}-fill`] = css(e.fill)
    vars[`ev-${name}-hover`] = css(e.hover)
    vars[`ev-${name}-stripe`] = css(e.stripe)
    vars[`ev-${name}-text`] = css(e.text)
    vars[`ev-${name}-solid`] = css(e.solid)
    vars[`ev-${name}-on-solid`] = css(e.onSolid)
    report.push({ pair: `${name} text on fill`, ratio: contrast(e.text, e.fill), min: MIN.normal })
    report.push({ pair: `${name} text on hover`, ratio: contrast(e.text, e.hover), min: MIN.normal })
    report.push({ pair: `${name} on-solid on solid`, ratio: contrast(e.onSolid, e.solid), min: MIN.normal })
  }

  return { vars, meta: { themeColor: hex(bg), accent: hex(accent), report } }
}

/**
 * One event colour in one mode: a soft fill for the block, a stripe down its edge, text that reads on
 * the fill, and a solid version for selected or dragged events.
 */
export function eventColor(name: EventColor, mode: Mode, neutralHue: number, surface: Oklch) {
  const hue = EVENT_HUES[name]
  const grey = hue < 0
  const h = grey ? neutralHue : hue
  const k = grey ? 0.15 : 1
  const dark = mode === 'dark'
  // Yellows and limes look washed out at the same chroma as blues, so they get a little more.
  const warm = h > 60 && h < 135 ? 1.2 : 1
  const fill: Oklch = dark ? { l: 0.31, c: 0.065 * k * warm, h } : { l: 0.935, c: 0.05 * k * warm, h }
  const hover: Oklch = dark ? { l: 0.35, c: 0.075 * k * warm, h } : { l: 0.905, c: 0.065 * k * warm, h }
  const stripe = ensureContrast(dark ? { l: 0.74, c: 0.15 * k, h } : { l: 0.62, c: 0.17 * k, h }, surface, MIN.large)
  const textGuess: Oklch = dark ? { l: 0.93, c: 0.04 * k, h } : { l: 0.36, c: 0.12 * k, h }
  const text = ensureContrast(ensureContrast(textGuess, hover, MIN.normal), fill, MIN.normal)
  const solidGuess: Oklch = dark ? { l: 0.72, c: 0.15 * k, h } : { l: 0.56, c: 0.17 * k, h }
  const onSolidGuess: Oklch = dark ? { l: 0.17, c: 0.03 * k, h } : { l: 0.995, c: 0, h }
  const solid = ensureContrast(solidGuess, onSolidGuess, MIN.normal)
  const onSolid = ensureContrast(onSolidGuess, solid, MIN.normal)
  return { fill, hover, stripe, text, solid, onSolid }
}

export function themeCss(theme: Theme): string {
  return Object.entries(theme.vars)
    .map(([k, v]) => `--${k}:${v}`)
    .join(';')
}

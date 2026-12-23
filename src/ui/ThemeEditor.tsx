import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { getSettings, setSettings } from '../state/settings'
import { previewTheme } from '../theme/apply'
import { css, fromHex } from '../theme/color'
import { buildTheme, type Mode, type Theme } from '../theme/engine'
import type { Preset } from '../theme/presets'
import { cleanName, themeFile, type ThemeValues } from '../theme/share'
import { ChevronLeft, Link, Trash } from './icons'
import { Download } from './moreIcons'
import './ThemeEditor.css'

/*
  Making a theme. You choose colours; the engine chooses how light each part is, which is what keeps text
  readable. So a colour that would fail as a button is moved until its label reads, and the panel says so
  instead of refusing it. Changes show on the calendar behind at once and are saved as you go.
*/

const wheel = (l: number, c: number) => `linear-gradient(to right in oklch longer hue, oklch(${l} ${c} 0), oklch(${l} ${c} 360))`
const tool = 'grid size-8 place-items-center rounded-md text-muted outline-none hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-focus'

function Slider({ label, value, max, says, track, onChange }: { label: string; value: number; max: number; says: string; track: string; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center gap-3 text-xs">
      <span className="w-20 shrink-0 text-muted">{label}</span>
      <input type="range" min={0} max={max} step={max / 200} value={value} aria-label={label} aria-valuetext={says} onChange={(e) => onChange(Number(e.target.value))} className="range w-full min-w-0 flex-1" style={{ '--track': track } as CSSProperties} />
    </label>
  )
}

/** A tiny week in the theme, so light and dark are both in view whichever one you use. */
function Sample({ theme, name }: { theme: Theme; name: string }) {
  const v = theme.vars
  const worst = Math.min(...theme.meta.report.map((r) => r.ratio))
  return (
    <figure className="min-w-0 flex-1">
      <div aria-hidden className="flex h-20 overflow-hidden rounded-md text-2xs font-semibold ring-1 ring-line" style={{ background: v.bg, color: v.fg }}>
        <div className="flex w-1/4 flex-col gap-1 p-1.5" style={{ background: v.surface }}>
          <span className="h-1 rounded-full" style={{ background: v['line-strong'] }} />
          <span className="h-1 w-2/3 rounded-full" style={{ background: v['line-strong'] }} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1 p-1.5">
          <span className="self-end rounded px-1.5 leading-4" style={{ background: v.accent, color: v['accent-fg'] }}>New</span>
          <span className="truncate rounded-[3px] border-l-2 px-1 leading-4" style={{ background: v['ev-blue-fill'], color: v['ev-blue-text'], borderColor: v['ev-blue-stripe'] }}>Standup</span>
          <span className="truncate font-normal leading-4" style={{ color: v['accent-text'] }}>Today</span>
        </div>
      </div>
      <figcaption className="tnum mt-1 flex justify-between text-2xs text-muted"><span>{name}</span><span title="The lowest contrast of any text in this theme. WCAG AA asks for 4.5.">{(Math.floor(worst * 10) / 10).toFixed(1)} : 1</span></figcaption>
    </figure>
  )
}

export function ThemeEditor({ theme, mode, onDone, onDelete, onCopy }: { theme: Preset; mode: Mode; onDone: () => void; onDelete: () => void; onCopy: (t: ThemeValues) => void }) {
  const [draft, setDraft] = useState<ThemeValues>(theme)
  const [typed, setTyped] = useState<string | null>(null)
  const light = useMemo(() => buildTheme({ mode: 'light', accent: draft.accent, neutral: draft.neutral }), [draft.accent, draft.neutral])
  const dark = useMemo(() => buildTheme({ mode: 'dark', accent: draft.accent, neutral: draft.neutral }), [draft.accent, draft.neutral])
  const shown = (mode === 'dark' ? dark : light).meta.accent

  // Dragging repaints the calendar once per frame, and is saved when it pauses (or the panel closes).
  const pending = useRef<{ frame: number; timer: ReturnType<typeof setTimeout>; save: () => void } | null>(null)
  useEffect(() => () => pending.current?.save(), [])
  const hush = () => {
    if (!pending.current) return
    cancelAnimationFrame(pending.current.frame)
    clearTimeout(pending.current.timer)
  }
  const update = (patch: Partial<ThemeValues>) => {
    const next = { ...draft, ...patch }
    setDraft(next)
    hush()
    const save = () => {
      hush()
      pending.current = null
      const { themes } = getSettings()
      previewTheme(next)
      setSettings({ themes: themes.map((t) => (t.id === theme.id ? { ...next, id: t.id, name: cleanName(next.name) || theme.name } : t)) })
      previewTheme(null)
    }
    pending.current = { frame: requestAnimationFrame(() => previewTheme(next)), timer: setTimeout(save, 250), save }
  }
  const drop = () => {
    // Deleting mustn't be followed by a late save of the last drag.
    hush()
    pending.current = null
    previewTheme(null)
    onDelete()
  }

  const { accent: a, neutral: n } = draft
  const picked = typed === null ? null : fromHex(typed)
  const pickedHex = picked && `#${typed!.trim().replace('#', '').toLowerCase()}`
  const moved = pickedHex && (light.meta.accent !== pickedHex || dark.meta.accent !== pickedHex)

  return (
    <div className="flex flex-col gap-3.5">
      <div className="-mx-1 flex items-center gap-1">
        <button type="button" autoFocus aria-label="Back to themes" onClick={onDone} className={tool}><ChevronLeft /></button>
        <input aria-label="Theme name" value={draft.name} maxLength={24} onChange={(e) => update({ name: e.target.value })} className="field min-w-0 flex-1 !bg-transparent font-semibold" />
        <button type="button" aria-label="Copy a link to this theme" onClick={() => onCopy({ ...draft, name: cleanName(draft.name) || theme.name })} className={tool}><Link /></button>
        <button type="button" aria-label="Download this theme as a file" onClick={() => void import('../data/backup').then((m) => m.download(`${m.slug(draft.name)}.daymark-theme.json`, themeFile(draft), 'application/json'))} className={tool}><Download /></button>
        <button type="button" aria-label="Delete this theme" onClick={drop} className={tool}><Trash /></button>
      </div>

      <div className="flex gap-2"><Sample theme={light} name="Light" /><Sample theme={dark} name="Dark" /></div>

      <fieldset className="flex min-w-0 flex-col gap-2.5">
        <legend className="mb-2 text-2xs font-medium uppercase tracking-wide text-muted">Accent</legend>
        <Slider label="Colour" value={a.h} max={360} says={`${Math.round(a.h)} degrees`} track={wheel(0.68, 0.15)} onChange={(h) => (setTyped(null), update({ accent: { ...a, h } }))} />
        <Slider label="Strength" value={a.c} max={0.25} says={`${Math.round(a.c * 400)}%`} track={`linear-gradient(to right, ${css({ l: 0.68, c: 0, h: a.h })}, ${css({ l: 0.68, c: 0.25, h: a.h })})`} onChange={(c) => (setTyped(null), update({ accent: { ...a, c } }))} />
        <label className="flex items-center gap-3 text-xs">
          <span className="w-20 shrink-0 text-muted">Or a code</span>
          <span aria-hidden className="size-5 shrink-0 rounded-full" style={{ background: shown }} />
          <input
            value={typed ?? shown}
            spellCheck={false}
            aria-label="Accent as a hex code"
            aria-describedby="guard"
            aria-invalid={typed !== null && !picked}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              setTyped(e.target.value)
              const c = fromHex(e.target.value)
              if (c) update({ accent: { h: c.h, c: Math.min(c.c, 0.25) } })
            }}
            className="field tnum w-full min-w-0 flex-1"
          />
        </label>
      </fieldset>

      <fieldset className="flex min-w-0 flex-col gap-2.5">
        <legend className="mb-2 text-2xs font-medium uppercase tracking-wide text-muted">Background</legend>
        <Slider label="Tint" value={n.h} max={360} says={`${Math.round(n.h)} degrees`} track={wheel(0.88, 0.05)} onChange={(h) => update({ neutral: { ...n, h } })} />
        <Slider label="Strength" value={n.c} max={0.03} says={`${Math.round((n.c / 0.03) * 100)}%`} track={`linear-gradient(to right, ${css({ l: 0.9, c: 0, h: n.h })}, ${css({ l: 0.85, c: 0.07, h: n.h })})`} onChange={(c) => update({ neutral: { ...n, c } })} />
      </fieldset>

      <p id="guard" aria-live="polite" className="rounded-md bg-sunken px-2.5 py-2 text-2xs text-muted">
        {typed !== null && !picked ? 'A code looks like #5b6ad0.' : moved ? `${pickedHex} is drawn as ${light.meta.accent} in light and ${dark.meta.accent} in dark, so text on it stays readable.` : 'Any colours work. Each one is made lighter or darker until its text meets WCAG AA.'}
      </p>
    </div>
  )
}

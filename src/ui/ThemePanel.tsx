import { useState } from 'react'
import { Radio, RadioGroup, Switch } from 'react-aria-components'
import { getSettings, setSettings, useSettings, type Settings } from '../state/settings'
import { toast } from '../state/toast'
import { buildTheme, type Mode } from '../theme/engine'
import { DEFAULT_PRESET, PRESETS, type Preset } from '../theme/presets'
import { themeHash, type ThemeValues } from '../theme/share'
import { useMedia } from './hooks'
import { Link, Pencil } from './icons'
import { ThemeEditor } from './ThemeEditor'

/* Themes, light and dark, and how much fits on screen. Everything changes behind the panel as you pick. */

const label = 'mb-2 text-2xs font-medium uppercase tracking-wide text-muted'

const swatches = new Map<string, Record<string, string>>()
function swatch(t: ThemeValues, mode: Mode) {
  const key = `${mode}${themeHash({ ...t, name: '' })}`
  if (!swatches.has(key)) swatches.set(key, buildTheme({ mode, accent: t.accent, neutral: t.neutral }).vars)
  return swatches.get(key)!
}

function Tile({ theme, mode }: { theme: Preset; mode: Mode }) {
  const v = swatch(theme, mode)
  return (
    <Radio value={theme.id} aria-label={theme.name} className="group flex min-w-0 flex-col items-center gap-1 outline-none">
      <span className="relative grid h-10 w-full place-items-center overflow-hidden rounded-md ring-1 ring-line transition-shadow group-data-selected:ring-2 group-data-selected:ring-accent group-data-focus-visible:ring-2 group-data-focus-visible:ring-focus" style={{ background: v.bg }}>
        <span className="absolute inset-y-0 left-0 w-1/3" style={{ background: v.surface }} />
        <span className="relative size-3.5 rounded-full" style={{ background: v.accent }} />
      </span>
      <span className="max-w-full truncate text-2xs text-muted group-data-selected:text-fg">{theme.name}</span>
    </Radio>
  )
}

function Choice<K extends string>({ name, value, options, onChange }: { name: string; value: K; options: [K, string][]; onChange: (v: K) => void }) {
  return (
    <RadioGroup value={value} onChange={(v) => onChange(v as K)} aria-label={name} orientation="horizontal">
      <div className={label}>{name}</div>
      <div className="flex gap-0.5 rounded-md bg-sunken p-0.5">
        {options.map(([id, text]) => <Radio key={id} value={id} className="segment flex-1 text-center !px-1">{text}</Radio>)}
      </div>
    </RadioGroup>
  )
}

async function copyLink(t: ThemeValues) {
  try {
    await navigator.clipboard.writeText(`${location.origin}${location.pathname}${themeHash(t)}`)
    toast(`Link to “${t.name}” copied`)
  } catch {
    toast('The browser didn’t allow copying')
  }
}

/** "My theme", then "My theme 2", and so on. */
function freshName(taken: string[]) {
  for (let i = 1; ; i++) {
    const name = i === 1 ? 'My theme' : `My theme ${i}`
    if (!taken.includes(name)) return name
  }
}

export default function ThemePanel() {
  const s = useSettings()
  // Read from state, not a function call, so the previews re-render when the mode or the system setting changes.
  const systemDark = useMedia('(prefers-color-scheme: dark)')
  const mode = s.mode === 'system' ? (systemDark ? 'dark' : 'light') : s.mode
  const [editing, setEditing] = useState(false)
  const mine = s.themes.find((t) => t.id === s.preset)
  const current = mine ?? PRESETS.find((p) => p.id === s.preset) ?? DEFAULT_PRESET

  const customise = () => {
    if (!mine) {
      const theme = { ...current, id: `my-${Date.now().toString(36)}`, name: freshName(s.themes.map((t) => t.name)) }
      setSettings({ themes: [...s.themes, theme], preset: theme.id })
    }
    setEditing(true)
  }
  const remove = (t: Preset) => {
    setEditing(false)
    const before = s.themes.indexOf(t)
    setSettings({ themes: s.themes.filter((x) => x !== t), preset: DEFAULT_PRESET.id })
    toast(`Deleted “${t.name}”`, { label: 'Undo', run: () => setSettings({ themes: getSettings().themes.toSpliced(before, 0, t), preset: t.id }) })
  }

  if (editing && mine) return <ThemeEditor key={mine.id} theme={mine} mode={mode} onDone={() => setEditing(false)} onDelete={() => remove(mine)} onCopy={(t) => void copyLink(t)} />

  return (
    <div className="flex flex-col gap-4">
      <div>
        <RadioGroup value={current.id} onChange={(v) => setSettings({ preset: v })} aria-label="Theme">
          <div className={label}>Theme</div>
          <div className="grid grid-cols-5 gap-2">{PRESETS.map((p) => <Tile key={p.id} theme={p} mode={mode} />)}</div>
          {s.themes.length > 0 && (
            <>
              <div className={`${label} mt-3`}>Yours</div>
              <div className="grid max-h-36 grid-cols-5 gap-2 overflow-y-auto p-0.5 scroll-quiet">{s.themes.map((p) => <Tile key={p.id} theme={p} mode={mode} />)}</div>
            </>
          )}
        </RadioGroup>
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={customise} className="btn btn-outline flex-1 !h-8 !text-xs focus-visible:ring-2 focus-visible:ring-focus"><Pencil className="size-3.5" />{mine ? 'Edit theme' : 'Make it yours'}</button>
          <button type="button" onClick={() => void copyLink(current)} className="btn btn-outline flex-1 !h-8 !text-xs focus-visible:ring-2 focus-visible:ring-focus"><Link className="size-3.5" />Copy link</button>
        </div>
      </div>
      <Choice<Settings['mode']> name="Mode" value={s.mode} options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]} onChange={(v) => setSettings({ mode: v })} />
      <Choice<Settings['density']> name="Density" value={s.density} options={[['compact', 'Compact'], ['comfortable', 'Comfortable'], ['roomy', 'Roomy']]} onChange={(density) => setSettings({ density })} />
      <Choice name="Text size" value={String(s.textSize)} options={[['0.9', 'Small'], ['1', 'Normal'], ['1.12', 'Large'], ['1.25', 'Larger']]} onChange={(v) => setSettings({ textSize: Number(v) })} />
      <Switch isSelected={s.highContrast} onChange={(v) => setSettings({ highContrast: v })} className="switch flex items-center justify-between text-xs outline-none">
        High contrast
        <span className="switch-track"><span className="switch-thumb" /></span>
      </Switch>
    </div>
  )
}

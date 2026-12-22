import { Button, Dialog, DialogTrigger, Popover, Radio, RadioGroup, Switch } from 'react-aria-components'
import { setSettings, useSettings, type Settings } from '../state/settings'
import { buildTheme } from '../theme/engine'
import { useMedia } from './hooks'
import { PRESETS } from '../theme/presets'
import { Palette } from './icons'

/*
  A first look at personalisation: curated themes, light/dark/system and high contrast.
  The full editor (pick any accent, live contrast checks, share a theme) comes in phase 3.
*/
export function ThemeMenu() {
  const s = useSettings()
  // Read from state, not a function call, so the previews re-render when the mode or the system setting changes.
  const systemDark = useMedia('(prefers-color-scheme: dark)')
  const mode = s.mode === 'system' ? (systemDark ? 'dark' : 'light') : s.mode
  return (
    <DialogTrigger>
      <Button aria-label="Appearance" className="grid size-8 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg data-pressed:bg-hover">
        <Palette />
      </Button>
      <Popover placement="bottom end" offset={6} className="shadow-pop w-72 rounded-(--radius-lg) bg-raised p-3 outline-none">
        <Dialog aria-label="Appearance" className="outline-none">
          <RadioGroup value={s.preset} onChange={(v) => setSettings({ preset: v })} aria-label="Theme" className="mb-3">
            <div className="mb-2 text-2xs font-medium uppercase tracking-wide text-muted">Theme</div>
            <div className="grid grid-cols-5 gap-2">
              {PRESETS.map((p) => {
                const t = buildTheme({ mode, accent: p.accent, neutral: p.neutral })
                return (
                  <Radio key={p.id} value={p.id} aria-label={p.name} className="group flex flex-col items-center gap-1 outline-none">
                    <span
                      className="relative grid h-10 w-full place-items-center overflow-hidden rounded-md ring-1 ring-line transition-shadow group-data-selected:ring-2 group-data-selected:ring-accent group-data-focus-visible:ring-2 group-data-focus-visible:ring-focus"
                      style={{ background: t.vars.bg }}
                    >
                      <span className="absolute inset-y-0 left-0 w-1/3" style={{ background: t.vars.surface }} />
                      <span className="relative size-3.5 rounded-full" style={{ background: t.vars.accent }} />
                    </span>
                    <span className="text-2xs text-muted group-data-selected:text-fg">{p.name}</span>
                  </Radio>
                )
              })}
            </div>
          </RadioGroup>

          <RadioGroup value={s.mode} onChange={(v) => setSettings({ mode: v as Settings['mode'] })} aria-label="Mode" orientation="horizontal" className="mb-3">
            <div className="mb-2 text-2xs font-medium uppercase tracking-wide text-muted">Mode</div>
            <div className="grid grid-cols-3 gap-0.5 rounded-md bg-sunken p-0.5">
              {(['system', 'light', 'dark'] as const).map((m) => (
                <Radio key={m} value={m} className="rounded-[5px] py-1 text-center text-xs capitalize text-muted outline-none transition-colors data-selected:bg-raised data-selected:font-medium data-selected:text-fg data-selected:shadow-sm data-focus-visible:ring-2 data-focus-visible:ring-focus">
                  {m}
                </Radio>
              ))}
            </div>
          </RadioGroup>

          <Switch isSelected={s.highContrast} onChange={(v) => setSettings({ highContrast: v })} className="group flex items-center justify-between text-xs outline-none">
            <span>High contrast</span>
            <span className="flex h-5 w-8 items-center rounded-full bg-line-strong p-0.5 transition-colors group-data-selected:bg-accent group-data-focus-visible:ring-2 group-data-focus-visible:ring-focus">
              <span className="size-4 rounded-full bg-raised shadow-sm transition-transform duration-(--dur-quick) group-data-selected:translate-x-3" />
            </span>
          </Switch>
        </Dialog>
      </Popover>
    </DialogTrigger>
  )
}

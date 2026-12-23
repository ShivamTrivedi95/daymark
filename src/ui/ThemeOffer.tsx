import { useEffect } from 'react'
import { getSettings, setSettings } from '../state/settings'
import { toast } from '../state/toast'
import { previewTheme } from '../theme/apply'
import { PRESETS } from '../theme/presets'
import { sameTheme, type ThemeValues } from '../theme/share'

/* A theme from a link or a file: worn straight away, kept only if you say so. */

export default function ThemeOffer({ open, theme, onDone }: { open: boolean; theme: ThemeValues; onDone: () => void }) {
  useEffect(() => {
    if (!open) return
    previewTheme(theme, true)
    return () => previewTheme(null, true)
  }, [theme, open])

  const keep = () => {
    const { themes } = getSettings()
    const have = [...PRESETS, ...themes].find((t) => t.name === theme.name && sameTheme(t, theme))
    const id = have?.id ?? `my-${Date.now().toString(36)}`
    setSettings({ preset: id, themes: have ? themes : [...themes, { ...theme, id }] })
    toast(`Now using “${theme.name}”`)
    onDone()
  }

  return (
    <div role="dialog" aria-modal="false" aria-label="A shared theme" onKeyDown={(e) => e.key === 'Escape' && onDone()} data-exiting={!open || undefined} className="toast fold-safe shadow-pop fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md flex-wrap items-center gap-x-3 gap-y-2 rounded-(--radius-lg) bg-raised p-3 pl-4">
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate text-sm font-semibold">{theme.name}</p>
        <p className="text-xs text-muted">A shared theme. You’re trying it on.</p>
      </div>
      <div className="ml-auto flex gap-1">
        <button type="button" onClick={onDone} className="btn btn-ghost focus-visible:ring-2 focus-visible:ring-focus">No thanks</button>
        <button type="button" autoFocus onClick={keep} className="btn btn-primary focus-visible:ring-2 focus-visible:ring-focus">Keep it</button>
      </div>
    </div>
  )
}

import { useMemo, useState } from 'react'
import { ComboBox, Input, ListBox, ListBoxItem, Popover } from 'react-aria-components'
import { Temporal } from '../lib/temporal'
import { zoneCity } from './format'

/*
  Picking a time zone by typing a city, a region, or an offset ("+5:30"). The list is the browser's own.
  Offsets are worked out for the date in question, so a zone's summer and winter times are both right.
*/

const offset = (tz: string, at: number) => {
  const m = /^([+-])(\d{2}):(\d{2})/.exec(Temporal.Instant.fromEpochMilliseconds(at).toZonedDateTimeISO(tz).offset)
  if (!m || (m[2] === '00' && m[3] === '00')) return 'GMT'
  return `GMT${m[1]}${+m[2]}${m[3] === '00' ? '' : `:${m[3]}`}`
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[_/]/g, ' ')
let names: { id: string; city: string; text: string }[] | undefined
const zones = () => (names ??= [...new Set([...Intl.supportedValuesOf('timeZone'), 'UTC'])].map((id) => ({ id, city: zoneCity(id), text: fold(`${zoneCity(id)} ${id}`) })))

export function ZonePicker({ label, value, at, placeholder, onChange, className = '' }: { label: string; value: string | null; at?: number; placeholder?: string; onChange: (tz: string) => void; className?: string }) {
  const [now] = useState(() => Date.now())
  const when = at ?? now
  const shown = value ? `${zoneCity(value)} (${offset(value, when)})` : ''
  const [text, setText] = useState<string | null>(null)
  const items = useMemo(() => {
    const q = fold(text ?? '').trim()
    const found = !q
      ? zones()
      : /^(gmt|utc)?\s?[+-]\d/.test(q)
        ? zones().filter((z) => offset(z.id, when).toLowerCase().startsWith(`gmt${q.replace(/^(gmt|utc)\s?/, '').replace(/^([+-])0/, '$1')}`))
        : zones().filter((z) => q.split(/\s+/).every((w) => z.text.includes(w))).sort((a, b) => Number(b.text.startsWith(q)) - Number(a.text.startsWith(q)))
    return found.slice(0, 50).map((z) => ({ ...z, off: offset(z.id, when) }))
  }, [text, when])

  return (
    <ComboBox
      aria-label={label}
      items={items}
      inputValue={text ?? shown}
      onInputChange={setText}
      selectedKey={value}
      onSelectionChange={(k) => k !== null && (onChange(String(k)), setText(null))}
      onBlur={() => setText(null)}
      menuTrigger="input"
      allowsEmptyCollection
      defaultFilter={() => true}
      className={`min-w-0 ${className}`}
    >
      <Input placeholder={placeholder ?? 'Type a city'} onFocus={(e) => e.target.select()} className="field w-full" />
      <Popover className="menu shadow-pop max-h-60 min-w-(--trigger-width) overflow-y-auto rounded-lg bg-raised p-1 outline-none scroll-quiet">
        <ListBox className="outline-none" renderEmptyState={() => <p className="px-2 py-1.5 text-sm text-muted">No zone matches that.</p>}>
          {(z: (typeof items)[number]) => (
            // The same words as `shown`: if they differ, picking the same zone again reads as typing and reopens the list.
            <ListBoxItem id={z.id} textValue={`${z.city} (${z.off})`} className="menu-item justify-between gap-4">
              <span className="truncate">{z.city}{z.id.includes('/') && <span className="ml-1.5 text-2xs text-muted">{z.id.split('/')[0]}</span>}</span>
              <span className="tnum shrink-0 text-2xs text-muted">{z.off}</span>
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </ComboBox>
  )
}

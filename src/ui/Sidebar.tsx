import { useState } from 'react'
import { Button, Checkbox } from 'react-aria-components'
import { downloadBackup, exportCalendars } from '../data/backup'
import { db } from '../data/db'
import { addCalendar, deleteCalendars, keepCalendar, updateCalendar } from '../data/mutations'
import type { CalendarRow } from '../engine/model'
import type { PlainDate } from '../engine/time'
import { toast } from '../state/toast'
import { Check, Link, Lock, Logo, More, Plus } from './icons'
import { MenuButton, Menus } from './MenuButton'
import { MiniMonth } from './MiniMonth'

type Props = {
  calendars: CalendarRow[]
  today: PlainDate
  visible: PlainDate[]
  firstDay: number
  onPick: (d: PlainDate) => void
  onImport: () => void
  onFollow: () => void
  onSettings: () => void
  onVersions: () => void
  narrow?: boolean
}

const menuButton = 'grid size-6 shrink-0 place-items-center rounded-md text-muted outline-none hover:bg-hover hover:text-fg data-focus-visible:ring-2 data-focus-visible:ring-focus data-pressed:bg-hover'

export function Sidebar({ calendars, today, visible, firstDay, onPick, onImport, onFollow, onSettings, onVersions, narrow }: Props) {
  const [renaming, setRenaming] = useState<string | null>(null)
  const sample = calendars.filter((c) => c.source?.kind === 'sample')

  const newCalendar = async () => setRenaming(await addCalendar())
  // Alt+click shows only that calendar; Alt+click it again shows them all.
  const solo = async (id: string) => {
    const onlyThis = calendars.every((c) => c.visible === (c.id === id))
    await db.calendars.bulkPut(calendars.map((c) => ({ ...c, visible: onlyThis ? true : c.id === id })))
  }

  return (
    <nav aria-label="Calendars" className={`flex h-full flex-col gap-5 bg-surface pb-3 pt-3 ${narrow ? 'w-56' : 'w-64'}`}>
      <div className="flex h-8 items-center gap-2 px-4">
        <Logo />
        <span className="text-sm font-semibold tracking-tight">Daymark</span>
      </div>
      <MiniMonth today={today} visible={visible} firstDay={firstDay} onPick={onPick} />

      <section className="min-h-0 overflow-y-auto px-3 scroll-quiet">
        <div className="mb-1 flex items-center justify-between pl-1.5">
          <h2 className="text-2xs font-medium uppercase tracking-wide text-muted">My calendars</h2>
          <MenuButton label="Add a calendar" className={menuButton} menu={(close) => (
            <Menus kind="list" label="Add a calendar" close={close} onAction={(k) => (k === 'new' ? void newCalendar() : k === 'follow' ? onFollow() : onImport())} items={[{ id: 'new', label: 'New calendar' }, { id: 'import', label: 'Import a file (.ics, .csv)…' }, { id: 'follow', label: 'Follow a calendar link…' }]} />
          )}>
            <Plus className="size-3.5" />
          </MenuButton>
        </div>

        <ul>
          {calendars.map((c) =>
            renaming === c.id ? (
              <li key={c.id}>
                <label className="flex h-8 items-center gap-2.5 px-1.5">
                  <span aria-hidden className="size-4 shrink-0 rounded-[4px]" style={{ background: `var(--ev-${c.color}-solid)` }} />
                  <span className="sr-only">Calendar name</span>
                  <input
                    defaultValue={c.name}
                    autoFocus
                    onFocus={(e) => e.target.select()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur()
                      if (e.key === 'Escape') setRenaming(null)
                    }}
                    onBlur={(e) => {
                      const name = e.target.value.trim()
                      if (name && name !== c.name) void updateCalendar(c.id, { name })
                      setRenaming(null)
                    }}
                    className="field h-7 min-w-0 flex-1"
                  />
                </label>
              </li>
            ) : (
              <li key={c.id} className="group/row relative">
                <Checkbox
                  isSelected={c.visible}
                  onChange={(v) => db.calendars.update(c.id, { visible: v })}
                  // React Aria swallows the click's modifier keys, so Alt+click is caught before it.
                  onClickCapture={(e) => {
                    if (!e.altKey) return
                    e.preventDefault()
                    e.stopPropagation()
                    void solo(c.id)
                  }}
                  className="group flex h-8 items-center gap-2.5 rounded-md pl-1.5 pr-8 text-sm outline-none transition-colors hover:bg-hover data-focus-visible:ring-2 data-focus-visible:ring-focus"
                >
                  <span
                    className="grid size-4 shrink-0 place-items-center rounded-[4px] border-[1.5px] transition-colors duration-(--dur-quick)"
                    style={{ borderColor: `var(--ev-${c.color}-solid)`, background: c.visible ? `var(--ev-${c.color}-solid)` : 'transparent', color: `var(--ev-${c.color}-on-solid)` }}
                  >
                    <Check className={`size-3 transition-opacity ${c.visible ? 'opacity-100' : 'opacity-0'}`} />
                  </span>
                  <span className={`truncate ${c.visible ? '' : 'text-muted'}`}>{c.name}</span>
                  {c.link && <Link className={`-ml-1 size-3 shrink-0 ${c.link.error ? 'text-danger' : 'text-subtle'}`} />}
                  {c.link && <span className="sr-only">{c.link.error ? ', followed, last check failed' : ', followed'}</span>}
                </Checkbox>
                <MenuButton
                  label={`${c.name} options`}
                  className={`${menuButton} absolute right-1 top-1 opacity-0 group-hover/row:opacity-100 data-focus-visible:opacity-100 data-pressed:opacity-100 [@media(hover:none)]:opacity-100`}
                  menu={(close) => (
                    <Menus
                      kind="calendar"
                      calendar={c}
                      close={close}
                      onColor={(color) => void updateCalendar(c.id, { color })}
                      onAction={(k) => {
                        if (k === 'solo') void solo(c.id)
                        else if (k === 'rename') setRenaming(c.id)
                        else if (k === 'export') void exportCalendars([c.id])
                        else if (k === 'refresh') void import('../data/follow').then((m) => m.refreshNow(c.id))
                        else if (k === 'copy') void navigator.clipboard.writeText(c.link!.url).then(() => toast('Link copied'), () => toast('The browser didn’t allow copying'))
                        else if (k === 'keep') void keepCalendar(c.id)
                        else if (k === 'delete') void deleteCalendars([c.id])
                      }}
                    />
                  )}
                >
                  <More className="size-3.5" />
                </MenuButton>
              </li>
            ),
          )}
        </ul>

        {calendars.length === 0 && (
          <div className="mt-2 rounded-lg border border-dashed border-line-strong p-3 text-sm text-muted">
            No calendars yet.{' '}
            <button type="button" onClick={onImport} className="font-medium text-accent-text underline-offset-2 hover:underline">Import one</button> or{' '}
            <button type="button" onClick={() => void newCalendar()} className="font-medium text-accent-text underline-offset-2 hover:underline">start a new one</button>.
          </div>
        )}
      </section>

      {sample.length > 0 && (
        <div className="mx-3 rounded-lg bg-accent-soft p-3 text-xs">
          <p className="font-medium">This is a sample week to try things in.</p>
          <p className="mt-0.5 text-muted">Drag, edit and delete freely. Bring your own calendar in when you’re ready.</p>
          <div className="mt-2 flex gap-1.5">
            <Button onPress={onImport} className="btn btn-primary h-7 px-2.5 text-xs">Import mine</Button>
            <Button onPress={() => void deleteCalendars(sample.map((c) => c.id), 'Cleared the sample week')} className="btn btn-ghost h-7 px-2.5 text-xs">Clear sample</Button>
          </div>
        </div>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 pl-4 pr-3">
        <p className="flex items-center gap-1.5 text-2xs text-muted">
          <Lock className="size-3" /> Everything stays in this browser
        </p>
        <MenuButton label="Settings, import and export" placement="top end" className={menuButton} menu={(close) => (
          <Menus
            kind="list"
            label="Settings, import and export"
            close={close}
            onAction={(k) => (k === 'export' ? void exportCalendars() : k === 'backup' ? void downloadBackup() : k === 'settings' ? onSettings() : k === 'versions' ? onVersions() : k === 'follow' ? onFollow() : onImport())}
            items={[
              { id: 'import', label: 'Import a calendar (.ics, .csv)…' },
              { id: 'follow', label: 'Follow a calendar link…' },
              { id: 'export', label: 'Export all calendars (.ics)' },
              { id: 'backup', label: 'Download a backup (.json)', separatorBefore: true },
              { id: 'restore', label: 'Restore a backup…' },
              { id: 'settings', label: 'Settings', hint: ',', separatorBefore: true },
              { id: 'versions', label: 'Version history' },
            ]}
          />
        )}>
          <More className="size-3.5" />
        </MenuButton>
      </div>
    </nav>
  )
}

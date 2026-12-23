import { lazy, Suspense, useState, type ReactNode } from 'react'
import { Button, Dialog, Heading, Modal, ModalOverlay, Radio, RadioGroup, Switch } from 'react-aria-components'
import { cleanLink } from '../data/subscribe'
import { isOwn, type CalendarRow } from '../engine/model'
import { systemZone } from '../engine/time'
import { useInstall } from '../state/install'
import { setSettings, useSettings } from '../state/settings'
import { hourLabel, reminderLabel, zoneCity } from './format'
import { Close } from './icons'
import { Picker } from './Picker'
import { PROXY_GUIDE } from './SubscribeDialog'
import { durationLabel } from './timeInput'
import { ZonePicker } from './ZonePicker'

const ThemePanel = lazy(() => import('./ThemePanel'))

/* Everything takes effect as it's changed, so there's no Save button to forget. */

function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 border-t border-line py-2.5 first:border-t-0 @md:flex-row @md:items-center @md:justify-between @md:gap-6">
      <div className="min-w-0">
        <p className="text-sm">{label}</p>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2 @md:w-56 @md:justify-end">{children}</div>
    </div>
  )
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h3 className="mb-0.5 text-2xs font-medium uppercase tracking-wide text-muted">{title}</h3>
    {children}
  </section>
)

const WEEK_STARTS = [{ id: '1', label: 'Monday' }, { id: '6', label: 'Saturday' }, { id: '7', label: 'Sunday' }]

export default function SettingsDialog({ calendars, themes, onClose }: { calendars: CalendarRow[]; /** The smallest phones have no room for the palette button. */ themes: boolean; onClose: () => void }) {
  const s = useSettings()
  const install = useInstall()
  const supported = typeof Notification !== 'undefined'
  const [permission, setPermission] = useState(supported ? Notification.permission : 'denied')
  const hours = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ id: String(from + i), label: from + i === 24 ? 'Midnight' : hourLabel(from + i, s.hour12) }))

  return (
    <ModalOverlay isOpen isDismissable onOpenChange={(v) => !v && onClose()} className="drawer-overlay fixed inset-0 z-50 grid place-items-center bg-black/30 p-3">
      <Modal className="@container details shadow-pop max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-(--radius-lg) bg-raised p-5 outline-none scroll-quiet">
        <Dialog aria-label="Settings" className="flex flex-col gap-6 outline-none">
          <div className="flex items-center justify-between">
            <Heading slot="title" className="text-base font-semibold">Settings</Heading>
            <Button aria-label="Close" onPress={onClose} className="grid size-8 place-items-center rounded-md text-muted outline-none hover:bg-hover hover:text-fg data-focus-visible:ring-2 data-focus-visible:ring-focus"><Close /></Button>
          </div>

          <Section title="Calendar">
            <Row label="Week starts on">
              <Picker label="Week starts on" className="w-full" value={String(s.firstDay)} options={WEEK_STARTS.some((w) => w.id === String(s.firstDay)) ? WEEK_STARTS : [...WEEK_STARTS, { id: String(s.firstDay), label: 'Your region’s first day' }]} onChange={(v) => setSettings({ firstDay: Number(v) })} />
            </Row>
            <Row label="Time format">
              <RadioGroup aria-label="Time format" orientation="horizontal" value={s.hour12 ? '12' : '24'} onChange={(v) => setSettings({ hour12: v === '12' })} className="flex w-full rounded-md bg-sunken p-0.5 text-center">
                <Radio value="12" className="segment flex-1">1:30 PM</Radio>
                <Radio value="24" className="segment flex-1">13:30</Radio>
              </RadioGroup>
            </Row>
            <Row label="Working hours" hint="Shaded lighter in the week view.">
              <Picker label="Working hours start" className="flex-1" value={String(s.workStart)} options={hours(0, s.workEnd - 1)} onChange={(v) => setSettings({ workStart: Number(v) })} />
              <span aria-hidden className="text-muted">–</span>
              <Picker label="Working hours end" className="flex-1" value={String(s.workEnd)} options={hours(s.workStart + 1, 24)} onChange={(v) => setSettings({ workEnd: Number(v) })} />
            </Row>
          </Section>

          <Section title="New events">
            <Row label="Length">
              <Picker label="Default length" className="w-full" value={String(s.defaultLength)} options={[15, 25, 30, 45, 50, 60, 90, 120].map((m) => ({ id: String(m), label: durationLabel(m) }))} onChange={(v) => setSettings({ defaultLength: Number(v) })} />
            </Row>
            <Row label="Calendar">
              <Picker label="Default calendar" className="w-full" value={calendars.some((c) => isOwn(c) && c.id === s.defaultCalendar) ? s.defaultCalendar! : 'first'} options={[{ id: 'first', label: 'The first one showing' }, ...calendars.filter(isOwn).map((c) => ({ id: c.id, label: c.name, dot: c.color }))]} onChange={(v) => setSettings({ defaultCalendar: v === 'first' ? null : v })} />
            </Row>
            <Row label="Reminder">
              <Picker label="Default reminder" className="w-full" value={String(s.defaultReminder)} options={[{ id: 'null', label: 'None' }, ...[0, 5, 10, 15, 30, 60].map((m) => ({ id: String(m), label: reminderLabel(m, false, s.hour12) }))]} onChange={(v) => setSettings({ defaultReminder: v === 'null' ? null : Number(v) })} />
            </Row>
          </Section>

          {themes && <Section title="Appearance"><div className="border-t border-line pt-3"><Suspense><ThemePanel /></Suspense></div></Section>}

          <Section title="Time zones">
            <Row label="Follow this device" hint={`This device is on ${zoneCity(systemZone())} time.`}>
              <Switch aria-label="Follow this device" isSelected={!s.timeZone} onChange={(v) => setSettings({ timeZone: v ? null : systemZone() })} className="switch outline-none"><span className="switch-track block"><span className="switch-thumb" /></span></Switch>
            </Row>
            {s.timeZone && (
              <Row label="Show times in">
                <ZonePicker label="Show times in" className="w-full" value={s.timeZone} onChange={(timeZone) => setSettings({ timeZone })} />
              </Row>
            )}
            <Row label="Second time zone" hint="A second column of hours, on screens wider than a phone.">
              <ZonePicker label="Second time zone" className="flex-1" placeholder="None" value={s.secondZone} onChange={(secondZone) => setSettings({ secondZone })} />
              {s.secondZone && <Button aria-label="Remove the second time zone" onPress={() => setSettings({ secondZone: null })} className="grid size-8 shrink-0 place-items-center rounded-md text-muted outline-none hover:bg-hover hover:text-fg data-focus-visible:ring-2 data-focus-visible:ring-focus"><Close className="size-3.5" /></Button>}
            </Row>
          </Section>

          <Section title="Notifications">
            <Row
              label={!supported ? 'This browser can’t show notifications' : permission === 'granted' ? 'Notifications are on' : permission === 'denied' ? 'Notifications are blocked' : 'Notifications are off'}
              hint={permission === 'denied' && supported ? 'Allow them for this site in your browser’s settings. Until then, reminders show inside Daymark.' : 'Reminders come while Daymark is open, in a tab or as an installed app. There’s no server to send them once it’s closed.'}
            >
              {supported && permission === 'default' && <Button onPress={() => void Notification.requestPermission().then(setPermission)} className="btn btn-primary">Turn on</Button>}
            </Row>
          </Section>

          <Section title="Calendar links">
            <Row label="Your proxy" hint={<>For links whose site doesn’t let web pages read them. Whoever runs it can read those calendars, so use your own. <a href={PROXY_GUIDE} target="_blank" rel="noreferrer noopener" className="font-medium text-accent-text underline underline-offset-2">Set one up</a></>}>
              <input type="url" aria-label="Your proxy" placeholder="None" spellCheck={false} defaultValue={s.proxy ?? ''} onBlur={(e) => setSettings({ proxy: cleanLink(e.target.value) })} className="field w-full" />
            </Row>
          </Section>

          <Section title="Under the hood">
            <Row label="Craft meter" hint="Live frame times and input delay, and a slow-motion switch.">
              <Switch aria-label="Craft meter" isSelected={s.craft} onChange={(craft) => setSettings({ craft })} className="switch outline-none"><span className="switch-track block"><span className="switch-thumb" /></span></Switch>
            </Row>
          </Section>

          {install && (
            <Section title="App">
              <Row label="Install Daymark" hint="Its own window and icon, and it opens .ics files. Works offline either way.">
                <Button onPress={install} className="btn btn-primary">Install</Button>
              </Row>
            </Section>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  )
}

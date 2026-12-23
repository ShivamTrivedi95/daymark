import { useState, type FormEvent } from 'react'
import { Button, Dialog, Heading, Input, Modal, ModalOverlay, TextField } from 'react-aria-components'
import { parseInWorker } from '../data/backup'
import { change } from '../data/mutations'
import { cleanLink, fetchLink, linkMessage, LinkProblem, planFollow, type LinkError } from '../data/subscribe'
import type { ParsedCalendar } from '../engine/ics'
import type { CalendarRow } from '../engine/model'
import { setSettings, useSettings } from '../state/settings'
import { EVENT_COLORS, type EventColor } from '../theme/engine'
import { Close } from './icons'

/*
  Following a calendar by its link: paste it, see what's in it, then follow. When the calendar's site refuses
  to be read by a web page, this says so plainly and offers the two ways round it: a file, or your own proxy.
*/

export const PROXY_GUIDE = 'https://github.com/ShivamTrivedi95/daymark/tree/main/proxy'

type State = { step: 'link'; error?: LinkError | 'address' } | { step: 'checking' } | { step: 'preview'; parsed: ParsedCalendar; url: string; proxied: boolean }

export default function SubscribeDialog({ link, calendars, tz, onImport, onClose }: { link: string; calendars: CalendarRow[]; tz: string; onImport: () => void; onClose: () => void }) {
  const { proxy } = useSettings()
  const [text, setText] = useState(link)
  const [proxyText, setProxyText] = useState(proxy ?? '')
  const [state, setState] = useState<State>({ step: 'link' })
  const [name, setName] = useState('')
  const [color, setColor] = useState<EventColor>(() => EVENT_COLORS.find((c) => !calendars.some((x) => x.color === c)) ?? 'blue')
  const already = calendars.find((c) => c.link && c.link.url === cleanLink(text))

  const check = async (via: string | null) => {
    const url = cleanLink(text)
    if (!url) return setState({ step: 'link', error: 'address' })
    setState({ step: 'checking' })
    try {
      const { text: ics, proxied } = await fetchLink(url, via)
      const parsed = await parseInWorker({ kind: 'ics', text: ics, tz })
      setName(parsed.name ?? new URL(url).hostname)
      setState({ step: 'preview', parsed, url, proxied })
    } catch (e) {
      setState({ step: 'link', error: e instanceof LinkProblem ? e.kind : 'format' })
    }
  }
  const submit = (e: FormEvent) => (e.preventDefault(), void check(proxy))
  const useProxy = (e: FormEvent) => {
    e.preventDefault()
    const address = cleanLink(proxyText)
    if (!address) return
    setSettings({ proxy: address })
    void check(address)
  }
  const follow = async (e: FormEvent) => {
    e.preventDefault()
    if (state.step !== 'preview') return
    const order = Math.max(-1, ...calendars.map((c) => c.order)) + 1
    const { calendar, events } = planFollow(state.parsed, state.url, state.proxied, name.trim() || 'Followed calendar', color, order)
    onClose()
    await change(`Following ${calendar.name}`, { calendars: { put: [calendar] }, events: { put: events } })
  }

  const error = state.step === 'link' ? state.error : undefined
  const blocked = error === 'blocked' || error === 'proxy'
  return (
    <ModalOverlay isOpen isDismissable onOpenChange={(v) => !v && onClose()} className="drawer-overlay fixed inset-0 z-50 grid place-items-center bg-black/30 p-3">
      <Modal className="details shadow-pop max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-(--radius-lg) bg-raised p-5 outline-none scroll-quiet">
        <Dialog aria-label="Follow a calendar link" className="flex flex-col gap-4 outline-none">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Heading slot="title" className="text-base font-semibold">Follow a calendar link</Heading>
              <p className="mt-0.5 text-sm text-muted">Its events show up here and keep themselves up to date. You can’t change them.</p>
            </div>
            <Button aria-label="Close" onPress={onClose} className="-mr-1.5 -mt-1 grid size-8 shrink-0 place-items-center rounded-md text-muted outline-none hover:bg-hover hover:text-fg data-focus-visible:ring-2 data-focus-visible:ring-focus"><Close /></Button>
          </div>

          {state.step !== 'preview' ? (
            <>
              <form onSubmit={submit} className="flex gap-2" noValidate>
                <TextField aria-label="Calendar link" type="url" autoFocus value={text} onChange={(v) => (setText(v), state.step === 'link' && state.error && setState({ step: 'link' }))} isInvalid={!!error && !blocked} className="min-w-0 flex-1">
                  <Input placeholder="https://… or webcal://…" spellCheck={false} autoComplete="off" className="field w-full" aria-describedby="link-status" />
                </TextField>
                <Button type="submit" isDisabled={!text.trim() || state.step === 'checking'} className="btn btn-primary shrink-0">{state.step === 'checking' ? 'Checking…' : 'Check link'}</Button>
              </form>
              <div id="link-status" aria-live="polite" className="empty:hidden text-sm">
                {error && <p className="font-medium">{error === 'address' ? 'That doesn’t look like a link.' : linkMessage(error)}</p>}
                {already && !error && <p className="text-muted">You already follow this as “{already.name}”.</p>}
              </div>
              {blocked ? (
                <div className="flex flex-col gap-4">
                  <section>
                    <h3 className="text-sm font-medium">Use a file instead</h3>
                    <p className="mt-0.5 text-sm text-muted">Open the link in a new tab to download it, then import the file. It won’t update by itself.</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <a href={cleanLink(text) ?? undefined} target="_blank" rel="noreferrer noopener" className="btn btn-outline focus-visible:ring-2 focus-visible:ring-focus">Open the link</a>
                      <Button onPress={() => (onClose(), onImport())} className="btn btn-outline">Import a file…</Button>
                    </div>
                  </section>
                  <form onSubmit={useProxy} className="border-t border-line pt-3.5" noValidate>
                    <h3 className="text-sm font-medium">Or go through your own proxy</h3>
                    <p className="mt-0.5 text-sm text-muted">
                      A tiny program that fetches the calendar for you. Whoever runs it can read the calendars you follow through it, so use one you set up yourself.{' '}
                      <a href={PROXY_GUIDE} target="_blank" rel="noreferrer noopener" className="font-medium text-accent-text underline underline-offset-2">How to set one up</a>
                    </p>
                    <div className="mt-2 flex gap-2">
                      <TextField aria-label="Proxy address" type="url" value={proxyText} onChange={setProxyText} className="min-w-0 flex-1"><Input placeholder="https://your-proxy.workers.dev" spellCheck={false} className="field w-full" /></TextField>
                      <Button type="submit" isDisabled={!cleanLink(proxyText)} className="btn btn-primary shrink-0">Try it</Button>
                    </div>
                  </form>
                </div>
              ) : (
                <details className="rounded-md bg-sunken px-3 py-2 text-sm">
                  <summary className="cursor-default font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus">Where to find the link</summary>
                  <dl className="mt-2 flex flex-col gap-2 text-muted [&_dt]:font-medium [&_dt]:text-fg">
                    <div><dt>Google Calendar</dt><dd>On a computer: Settings, pick the calendar, then “Secret address in iCal format”.</dd></div>
                    <div><dt>Outlook</dt><dd>On the web: Settings, Calendar, Shared calendars, Publish a calendar, then the ICS link.</dd></div>
                    <div><dt>Apple</dt><dd>Share the calendar, turn on Public Calendar, then copy the link.</dd></div>
                    <div><dt>Keep secret links secret</dt><dd>Anyone who has one can read the calendar. Daymark keeps it in this browser.</dd></div>
                  </dl>
                </details>
              )}
            </>
          ) : (
            <form onSubmit={follow} className="flex flex-col gap-4">
              <ul className="flex flex-wrap gap-1.5" aria-label="What’s in the calendar">
                {[`${state.parsed.stats.events.toLocaleString()} event${state.parsed.stats.events === 1 ? '' : 's'}`, state.parsed.stats.recurring && `${state.parsed.stats.recurring} repeating`, state.parsed.app !== 'Unknown app' && `From ${state.parsed.app}`, state.proxied && 'Through your proxy']
                  .filter(Boolean).map((f) => <li key={String(f)} className="tnum rounded-md bg-sunken px-2 py-1 text-xs font-medium">{f}</li>)}
              </ul>
              <div className="flex items-center gap-2">
                <TextField aria-label="Calendar name" autoFocus value={name} onChange={setName} className="min-w-0 flex-1"><Input className="field w-full" /></TextField>
                <div className="flex gap-0.5" role="radiogroup" aria-label="Colour">
                  {[...new Set([color, ...EVENT_COLORS])].slice(0, 6).sort((a, b) => EVENT_COLORS.indexOf(a) - EVENT_COLORS.indexOf(b)).map((c) => (
                    <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} onClick={() => setColor(c)} className={`grid size-6 place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-focus ${color === c ? 'bg-hover' : ''}`}>
                      <span className="size-3.5 rounded-full" style={{ background: `var(--ev-${c}-solid)`, boxShadow: color === c ? '0 0 0 2px var(--raised), 0 0 0 3.5px var(--fg)' : undefined }} />
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-xs text-muted">Checked every hour while Daymark is open. Some calendar apps only publish changes a few times a day, so new events can take a while to arrive.</p>
              <div className="flex justify-end gap-2">
                <Button onPress={() => setState({ step: 'link' })} className="btn btn-ghost">Back</Button>
                <Button type="submit" className="btn btn-primary">Follow</Button>
              </div>
            </form>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  )
}

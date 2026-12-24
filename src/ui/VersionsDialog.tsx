import { Button, Heading } from 'react-aria-components'
import { VERSIONS } from '../versions'
import { Close } from './icons'
import { Popup } from './Popup'

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

/** What changed, version by version. The top one is what you're using now. */
export default function VersionsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Popup open={open} onClose={onClose} label="Version history" width="max-w-xl">
      <div className="mb-1 flex items-center justify-between">
        <Heading slot="title" className="text-base font-semibold">Version history</Heading>
        <Button aria-label="Close" onPress={onClose} className="grid size-8 place-items-center rounded-md text-muted outline-none hover:bg-hover hover:text-fg data-focus-visible:ring-2 data-focus-visible:ring-focus"><Close /></Button>
      </div>
      <ol aria-label="Versions, newest first">
        {VERSIONS.map((v, i) => (
          <li key={v.number} className="border-b border-line py-3 last:border-b-0">
            <p className="flex items-center gap-2 text-xs text-muted">
              <b className="font-semibold text-fg tabular-nums">{v.number}</b>
              <time dateTime={v.date}>{day.format(new Date(v.date))}</time>
              {i === 0 && <span>You’re on this</span>}
            </p>
            <h3 className="mt-0.5 text-sm font-semibold">{v.name}</h3>
            <ul className="mt-2 flex flex-col gap-1.5">
              {v.changes.map((c) => (
                <li key={c.what} className="flex text-sm">
                  <span className="w-14 shrink-0 text-muted">{c.kind}</span>
                  <span>{c.what}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </Popup>
  )
}

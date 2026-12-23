import { Button, Heading } from 'react-aria-components'
import { Popup } from './Popup'
import { Keys } from './CommandPalette'
import { Close } from './icons'

/* "?" shows every shortcut. Google Calendar's keys where it has one, so habits carry over. */

const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

const GROUPS: [string, [string, string][]][] = [
  ['Move around', [['T', 'Today'], ['J', 'Next period'], ['K', 'Previous period'], ['D', 'Day'], ['X', '3 days'], ['W', 'Week'], ['M', 'Month'], ['A', 'Agenda'], ['Y', 'Year'], ['/', 'Search events'], ['+ −', 'Taller or shorter hours'], ['0', 'Normal hours'], [`${mod} K`, 'Commands, or go to a date']]],
  ['Events', [['C', 'New event'], ['Q', 'Quick add, in words'], ['F', 'Find a free slot'], ['Enter', 'Open the focused event'], ['E', 'Edit'], ['Del', 'Delete'], ['Alt ↑ ↓', 'Move 15 minutes'], ['Alt ← →', 'Move a day'], ['Alt Shift ↑ ↓', 'Change the end'], [`${mod} ↵`, 'Save in the editor']]],
  ['With a pointer', [['Drag', 'On empty time: new event'], ['Drag', 'An event: move it'], ['Drag', 'Its top or bottom edge: resize'], ['Alt', 'While dropping: keep a copy'], ['Esc', 'Cancel a drag'], [`${mod}`, 'And the wheel: zoom the hours']]],
  ['Everything else', [['Z', 'Undo'], ['Shift Z', 'Redo'], [',', 'Settings'], ['?', 'This list']]],
]

export default function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Popup open={open} onClose={onClose} label="Keyboard shortcuts" width="max-w-2xl">
          <div className="mb-4 flex items-center justify-between">
            <Heading slot="title" className="text-base font-semibold">Keyboard shortcuts</Heading>
            <Button aria-label="Close" onPress={onClose} className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg"><Close /></Button>
          </div>
          <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {GROUPS.map(([name, rows]) => (
              <section key={name}>
                <h3 className="mb-1.5 text-2xs font-medium uppercase tracking-wide text-muted">{name}</h3>
                <dl className="flex flex-col">
                  {rows.map(([k, label], i) => (
                    <div key={i} className="flex items-center justify-between gap-3 border-b border-line py-1.5 text-sm last:border-b-0">
                      <dt>{label}</dt>
                      <dd><Keys keys={k} /></dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
    </Popup>
  )
}

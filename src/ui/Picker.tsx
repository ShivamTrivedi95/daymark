import { Button, ListBox, ListBoxItem, Popover, Select, SelectValue } from 'react-aria-components'
import { ChevronRight } from './icons'

/* A dropdown for choosing one of a few things, used by Settings and the import dialog. */

export type Option = { id: string; label: string; dot?: string }

export function Picker({ label, value, options, onChange, className = '' }: { label: string; value: string; options: Option[]; onChange: (id: string) => void; className?: string }) {
  return (
    <Select aria-label={label} selectedKey={value} onSelectionChange={(k) => onChange(String(k))} className={`min-w-0 ${className}`}>
      <Button className="field flex w-full items-center justify-between gap-2 text-left">
        <SelectValue className="flex min-w-0 items-center gap-2 truncate" />
        <ChevronRight className="size-3.5 shrink-0 rotate-90 text-muted" />
      </Button>
      <Popover className="menu shadow-pop max-h-72 min-w-(--trigger-width) overflow-y-auto rounded-lg bg-raised p-1 outline-none scroll-quiet">
        <ListBox items={options} className="outline-none">
          {(o) => (
            <ListBoxItem id={o.id} textValue={o.label} className="menu-item">
              {o.dot && <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: `var(--ev-${o.dot}-solid)` }} />}
              <span className="truncate">{o.label}</span>
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </Select>
  )
}

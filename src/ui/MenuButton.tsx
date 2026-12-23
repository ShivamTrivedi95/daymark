import { Suspense, useState, type ReactNode } from 'react'
import { part } from '../lib/part'
import { Button, DialogTrigger, Popover, type PopoverProps } from 'react-aria-components'

/*
  A button that opens a menu whose contents load on first open. React Aria's menu (keyboard navigation,
  typeahead, submenus) is a big module; nobody needs it before they click a "⋯", so it stays off the first load.
*/

// oxlint-disable-next-line react/only-export-components -- a component, loaded on demand
export const Menus = part(() => import('./menus'))

type Props = {
  label: string
  className: string
  children: ReactNode
  placement?: PopoverProps['placement']
  menu: (close: () => void) => ReactNode
}

export function MenuButton({ label, className, children, placement = 'bottom end', menu }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <DialogTrigger isOpen={open} onOpenChange={setOpen}>
      <Button aria-label={label} className={className}>{children}</Button>
      <Popover placement={placement} className="menu shadow-pop min-w-48 rounded-lg bg-raised p-1 outline-none">
        <Suspense fallback={<div data-loading-part className="h-8 w-48" />}>{menu(() => setOpen(false))}</Suspense>
      </Popover>
    </DialogTrigger>
  )
}

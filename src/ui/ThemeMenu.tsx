import { Suspense } from 'react'
import { part } from '../lib/part'
import { Button, Dialog, DialogTrigger, Popover } from 'react-aria-components'
import { Palette } from './icons'

const load = () => import('./ThemePanel')
const ThemePanel = part(load)

/* The palette button. What's inside loads on hover or first open; nobody needs it to see their week. */
export function ThemeMenu() {
  return (
    <DialogTrigger>
      <Button aria-label="Appearance" onHoverStart={() => void load()} className="grid size-8 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg data-pressed:bg-hover">
        <Palette />
      </Button>
      <Popover placement="bottom end" offset={6} className="menu shadow-pop w-80 overflow-y-auto rounded-(--radius-lg) bg-raised p-3 outline-none scroll-quiet">
        <Dialog aria-label="Appearance" className="outline-none">
          <Suspense fallback={<div data-loading-part className="h-96" />}><ThemePanel /></Suspense>
        </Dialog>
      </Popover>
    </DialogTrigger>
  )
}

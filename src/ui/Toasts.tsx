import { dismiss, hold, useToast } from '../state/toast'
import { Close } from './icons'
import { Stay } from './Popup'

/* The undo bar. It sits above the phone's bottom bar, and stays while you point at it. */
export function Toasts({ raised }: { raised?: boolean }) {
  const now = useToast()
  return (
    // Marked as the top layer, so Undo still works while a panel or dialog is open and doesn't close it.
    <div data-react-aria-top-layer="true" role="status" aria-live="polite" className={`fold-safe pointer-events-none fixed inset-x-0 z-60 flex justify-center px-3 ${raised ? 'bottom-[calc(4rem+env(safe-area-inset-bottom))]' : 'bottom-5'}`}>
      <Stay value={now}>{(t, open) => (
        <div
          key={t.id}
          data-exiting={!open || undefined}
          onPointerEnter={() => hold(true)}
          onPointerLeave={() => hold(false)}
          onFocus={() => hold(true)}
          onBlur={() => hold(false)}
          className="toast pointer-events-auto flex max-w-full items-center gap-1 rounded-lg bg-fg py-1.5 pl-3.5 pr-1.5 text-sm text-bg shadow-pop"
        >
          <span className="min-w-0 truncate">{t.message}</span>
          {t.action && (
            <button
              type="button"
              onClick={() => (t.action!.run(), dismiss())}
              className="ml-2 shrink-0 rounded-md px-2 py-1 font-semibold text-accent-soft outline-none hover:bg-bg/15 focus-visible:ring-2 focus-visible:ring-focus"
            >
              {t.action.label}
            </button>
          )}
          <button type="button" aria-label="Dismiss" onClick={dismiss} className="grid size-7 shrink-0 place-items-center rounded-md opacity-70 outline-none hover:bg-bg/15 hover:opacity-100 focus-visible:ring-2 focus-visible:ring-focus">
            <Close className="size-3" />
          </button>
        </div>
      )}</Stay>
    </div>
  )
}

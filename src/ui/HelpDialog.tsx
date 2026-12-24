import ShortcutsDialog from './ShortcutsDialog'
import VersionsDialog from './VersionsDialog'

export type Help = 'keys' | 'versions'

/** The two lists you only read. They load together, the first time one is opened. */
export default function HelpDialog({ show, ...rest }: { show: Help; open: boolean; onClose: () => void }) {
  return show === 'keys' ? <ShortcutsDialog {...rest} /> : <VersionsDialog {...rest} />
}

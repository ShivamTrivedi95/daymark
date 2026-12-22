/// <reference lib="webworker" />
import { parseIcs } from '../engine/ics'

/* Parsing a big export (ten years, tens of thousands of events) happens here, off the main thread. */
self.onmessage = (e: MessageEvent<{ text: string; tz: string }>) => {
  try {
    self.postMessage({ ok: true, parsed: parseIcs(e.data.text, e.data.tz) })
  } catch (err) {
    self.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}

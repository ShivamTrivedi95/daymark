/// <reference lib="webworker" />
import { mapCsv, readCsv } from '../engine/csv'
import { parseIcs } from '../engine/ics'
import type { ParseJob } from '../data/restore'

/* Parsing a big export (ten years, tens of thousands of events) happens here, off the main thread. */
const run = (job: ParseJob) =>
  job.kind === 'ics' ? parseIcs(job.text, job.tz) : job.kind === 'csv-read' ? readCsv(job.text, job.order) : mapCsv(job.guess, job.mapping, job.tz)

self.onmessage = (e: MessageEvent<ParseJob>) => {
  try {
    self.postMessage({ ok: true, result: run(e.data) })
  } catch (err) {
    self.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}

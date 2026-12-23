import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { db, stressCount } from './data/db'
import { sampleData } from './data/sample'
import { stressData } from './data/stress'
import { systemZone, today } from './engine/time'
import { watchForMissingParts } from './lib/part'
import { startTheme } from './theme/apply'
import { App } from './ui/App'
import './index.css'

// The files needed to start are all here, so index.html stops watching for missing ones and lib/part.ts takes over.
document.documentElement.dataset.started = 'true'
sessionStorage.removeItem('daymark:retries')
startTheme()
watchForMissingParts()

// The first visit opens on a believable sample week instead of an empty grid.
async function seed() {
  const tz = systemZone()
  if (stressCount) await db.events.clear()
  else if (await db.settings.get('seeded')) return
  const { calendars, events } = stressCount ? stressData(today(tz), tz, stressCount) : sampleData(today(tz), tz)
  await db.transaction('rw', db.calendars, db.events, db.settings, async () => {
    await db.calendars.bulkPut(calendars)
    await db.events.bulkPut(events)
    await db.settings.put({ key: 'seeded', value: Date.now() })
  })
}
await seed()

performance.mark('daymark:data-ready')
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

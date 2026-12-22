import type { PlainDate } from '../engine/time'

/*
  Dates typed the way people say them: "today", "tomorrow", "fri", "next friday", "in 2 weeks",
  "14 mar", "march 14 2027", "2027-03-14", or just "march". Returns null for anything else.
  English words only for now; numbers and ISO dates work everywhere.
*/

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

const prefix = (list: string[], word: string) => (word.length >= 3 ? list.findIndex((w) => w.startsWith(word)) : -1)

export function parseDateQuery(input: string, today: PlainDate): PlainDate | null {
  const q = input.trim().toLowerCase().replace(/[,.]/g, ' ').replace(/\s+/g, ' ')
  if (!q) return null
  if (['today', 'tod', 'now'].includes(q)) return today
  if (['tomorrow', 'tmr', 'tmrw', 'tom'].includes(q)) return today.add({ days: 1 })
  if (q === 'yesterday') return today.subtract({ days: 1 })

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(q)
  if (iso) return safe(today, +iso[1], +iso[2], +iso[3])

  const rel = /^in (\d{1,3}) (day|days|week|weeks|month|months|year|years)$/.exec(q)
  if (rel) {
    const n = +rel[1]
    const unit = rel[2].replace(/s$/, '') as 'day' | 'week' | 'month' | 'year'
    return today.add({ [`${unit}s`]: n })
  }

  const wd = /^(next |this )?([a-z]+)$/.exec(q)
  if (wd) {
    const i = prefix(WEEKDAYS, wd[2])
    if (i !== -1) {
      const ahead = (i + 1 - today.dayOfWeek + 7) % 7
      return today.add({ days: ahead === 0 && wd[1] === 'next ' ? 7 : ahead })
    }
    const m = prefix(MONTHS, wd[2])
    if (m !== -1 && !wd[1]) {
      const year = m + 1 < today.month ? today.year + 1 : today.year
      return safe(today, year, m + 1, 1)
    }
  }

  // "14 mar", "14 march 2027", "mar 14", "march 14 2027"
  const dm = /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)(?: (\d{4}))?$/.exec(q)
  const md = /^([a-z]+) (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/.exec(q)
  const parts = dm ? { day: +dm[1], month: dm[2], year: dm[3] } : md ? { day: +md[2], month: md[1], year: md[3] } : null
  if (parts) {
    const m = prefix(MONTHS, parts.month)
    if (m === -1) return null
    if (parts.year) return safe(today, +parts.year, m + 1, parts.day)
    // Without a year, the next time that date comes round (a date earlier this year means next year).
    const thisYear = safe(today, today.year, m + 1, parts.day)
    if (!thisYear) return null
    return thisYear.since(today).days < -1 ? safe(today, today.year + 1, m + 1, parts.day) : thisYear
  }
  return null
}

function safe(today: PlainDate, year: number, month: number, day: number): PlainDate | null {
  if (month < 1 || month > 12 || day < 1) return null
  try {
    const d = today.with({ year, month, day }, { overflow: 'reject' })
    return d
  } catch {
    return null
  }
}

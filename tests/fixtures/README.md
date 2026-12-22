# Import fixtures

Calendar files shaped like each app's real export, with the quirks that break naive importers. They are hand-written from made-up events, not copied from anyone's calendar.

| File | What it tests |
|---|---|
| `google.ics` | `X-WR-TIMEZONE`, a weekly series with an `EXDATE`, a moved repeat (`RECURRENCE-ID`), a cancelled repeat, a UTC event, an event in another zone, a 3-day all-day event, a folded description with a Meet link, CRLF line endings |
| `outlook.ics` | Windows zone names (`W. Europe Standard Time`), an Outlook "Customized Time Zone", "last Monday of the month", a Teams link folded across lines, `X-MICROSOFT-CDO-ALLDAYEVENT` with both dates and midnight-to-midnight times, `BUSYSTATUS:FREE`, CRLF |
| `apple.ics` | Apple's own properties, a weekly series with an alarm, a multi-day trip, a yearly birthday from 1990, emoji, a `URL` |
| `proton.ics` | An IANA zone with no `VTIMEZONE`, `UNTIL` in UTC, a Zoom link in the description, an all-day event with no end |
| `fastmail.ics` | `DURATION` instead of `DTEND`, "2nd Tuesday" with `COUNT`, an extra `RDATE`, a zero-length reminder |
| `thunderbird.ics` | The old `/mozilla.org/…/Asia/Kolkata` zone prefix, `UNTIL` in UTC on a +05:30 zone, a floating time |
| `outlook.csv` | Outlook's CSV export: day-first dates, a multi-line description, an all-day row |
| `google.csv` | Google's CSV import format: month-first dates, 12-hour times |

Notion Calendar shows Google and iCloud accounts, so its events come out through those exports.

**To do before launch:** add real exports from a personal test account in each app (no real names), and keep these alongside them.

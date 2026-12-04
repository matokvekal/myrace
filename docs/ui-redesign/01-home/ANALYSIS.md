# Screen 01: Home / Race List (`/main`), current behaviour

A redesign must keep everything below. Sources: `src/app/main/page.tsx`, `main/components/*`,
`utils/raceDashboard.ts`, `utils/raceStatus.ts`, `utils/statusLabels.ts`.

## Views

| View | When |
|---|---|
| Empty | no races: Try Demo Race, Create new race, Browse server races (disabled, "Soon") |
| Home | default: LIVE + UPCOMING row, FINISHED row, download card |
| See All | one searchable list of every race |
| Create race | `AddRace` replaces the screen |

## Actions

| Area | Actions |
|---|---|
| Header | menu (drawer), messages (button with no action today), avatar (no action) |
| Drawer | Logout, Home, My Races, start-list template download, Contact & Support, Appearance (Light / Dark / Sun; Classic / Pro buttons), Language, Race Setup, Install app, Register / Login, feedback email, version |
| Home | Filter, See All, Add, previous / next race, open race, favourite, Show more (12 per page), Download a Race |
| Filter sheet | status LIVE / UPCOMING / FINISHED (multi), year, month, name or place, Clear, Close |
| See All | back, Add, search (name, location, date), sort Date → Name → Status, favourites only, Download, open, favourite, remove a downloaded view-only race (two taps) |
| Other Bike Races (saved links) | open spectator page, remove |
| Server builds | silent account sync with error + Retry; Create needs sign-in (`CreateRaceGate`); trial judges cannot create; shared cloud races section |

## Status rules

| Shown | Rule |
|---|---|
| RUNNING | stored status `running` |
| NOT STARTED | `upcoming` (an old ISO date reads as finished) |
| NOT FINISHED | never finished and the 24 h LIVE window is over |
| FINISHED | status `finished` |
| 🔒 Final | the race is finalized (locked); outranks the others |

Order: LIVE first (newest first), then UPCOMING (soonest first); FINISHED newest first, 12 per page.

## Observed problems (for the design to solve)

- Two sections are both titled "Other Bike Races".
- Large square tiles show few races; a horizontal row hides most of them.
- Dates, rider counts and badges are small and pale: weak in sunlight.
- Location and start time appear only in See All.
- Some labels are not translated (badges, filter sheet, empty state).

## Screenshots (`current/`)

`current-{mobile,tablet,desktop}[-full].png`, `state-{empty,filter,see-all,menu}.png`. Captured from a local build with no
server, using the invented data in `sample-data.cjs` (5 active races, 128 finished, 1 saved link). Server-only parts
(sync error, cloud races) are not pictured.

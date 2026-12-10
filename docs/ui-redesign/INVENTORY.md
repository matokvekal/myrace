# Application UI inventory (Modern redesign, TASK-014)

Taken 2026-12-05 from `App.tsx` and the component tree. Status: **Done** (Modern design exists), **To do**,
**Own design** (approved separately, not part of the Modern redesign unless the owner says so), **Unreached**
(code no route or screen uses today; verify before touching or removing).

| # | Screen | Parts: pages, dialogs, filters, forms, popups | Status |
|---|---|---|---|
| 01 | My Races | home, race cards, filter popup, side menu + Preferences, Create Race (`addRace`, CSV/photo steps behind it), Download a Race, create gate, empty state, Other Bike Races, account sync line, delete confirm | Home, cards, header, menu Done. To check: Create Race form, Download a Race, gate, filter and delete windows |
| 02 | Race page | top bar, race menu, wave timeline, tabs (CREATE), bib warning, local-only badge, publish control | Done (header, timeline, menu shell) |
| 03 | Check-In | Bib Plates, Bib Grid, quick add, bib / name edit, status modal, changes report | Done; status modal and changes report to check |
| 04 | START | three layouts, countdown dock, Cannot Start window, wave-in-progress notice, Check-In summary | Done (rc.29) |
| 05 | LIVE | cards, keypad, rider window, finish wave, joker, lookup, log, input plugins, settings | Done (rc.26) |
| 06 | BOARD | `BoardPage`, `LiveBoard`, wave blocks, "All results / Top 5", refresh, public share button | Done (rc.30, design layer) |
| 07 | RESULTS and standings | `ResultsPage`, `Results` (columns menu, sort/filter menu), rider detail + lap table, correction, amend, approve category / race, status badge, `standing/[heatId]`, `StandingCard` | Done (rc.30, design layer) |
| 08 | Public spectator | `SharePage` (RACE, RESULTS, LIVE), result filters, star, active wave strip, ads slots, other races | Done (rc.30, design layer) |
| 09a | Riders | `Riders` (actions menu, search), `EditRiders`, add rider, rider detail, import bib note, delete confirms | Done (rc.30, design layer) |
| 09b | Categories and waves | `Categories`, `CategoryManager`, `CategoryModal`, min lap, UCI rules field + help, colour picker | Done (rc.30, design layer) |
| 09c | Rider import | wizard (upload, mapping, bib conflicts, preview, progress), multi-day dialog, photo/OCR (capture, cropper) | Done (rc.30, design layer) |
| 09d | Race information | `Info`, finish race, merge import, export categories, audit log, server panel, share, trial links, El Niño link + QR scanner, invite judges | Done (rc.30, design layer) |
| 09e | Schedule | `Schedule`, wave editing | Done (rc.30, design layer) |
| 09f | Map | `MapCard`, `Map`, draw route, place search, `RaceMap` | Done (rc.30, design layer) |
| 10 | Account and team | `AccountPage`, `SignInForm`, Google button, `TeamPage`/`TeamPanel`, invite page, trial page, trial ended, sync badge, rejected actions | Done (rc.30, design layer) |
| 11 | Landing and legal | landing `/`, contact, terms, privacy, footer | Done (rc.30, design layer) |
| 12 | App-wide windows | toasts, update prompt, install prompt, database update notice, loader, info / delete modals, buttons | Done (rc.30, design layer) |
| - | Training Simulator shell | stage picker and bar (`simulator/shell`) | To check against the Modern look |
| - | Race TV | `share/broadcast/*` | Own design (`docs/race-tv/APPROVED-DESIGN.md`) |
| - | Broadcast Studio | `studio/*` (planner, riders, ads, log, preview) | Own design; ask the owner |

**Unreached or legacy (verify before any work):** the non-`simple` layout of `StartManager` (see
`04-start/ANALYSIS.md`), `/login`, `/otp`, `/loginerror` with a server configured, `/landing2`, `components/arcade`,
`components/cloud`, `components/otpbox`, `live/SharedRacesSection`.

Status 2026-12-05: closed with rc.30, pending the owner's review. Requested audit: every row above gets before/after screenshots at phone, tablet and desktop, in
Light, Dark and Sun, Hebrew and English, plus its functional tests.

---

Earlier record (TASK-003, 2026-12-04), kept as written. Its "nothing starts without approval" rule was replaced
on 2026-12-05 for the remaining screens.

## TASK-003: Stitch inventory and proposed order

Prepared 2026-12-04. Stitch project "COMMISSAIRE APP UI" (`4899327763075244991`). Nothing after Screen 01 starts
without the owner's approval.

## What the project contains (13 items, all for Screen 01)

| Stitch item | Maps to | State |
|---|---|---|
| Race Portal: Full Page (Metallic Edition) | `/main` (`main/page.tsx`) | **Approved**, built as Modern |
| Race Portal: B: Metallic Credit Card Edition | `/main` | **Approved** (card look), built |
| Side Menu: A: Luxury Metallic Style | side menu (`HeaderMain.tsx`) | **Approved**, built |
| Race Portal: B: Luxury Cycling Storefront | `/main` | Superseded by the Metallic Edition |
| Race Portal: A: Sports Magazine, C: Sports Event Discovery | `/main` | Not chosen |
| Side Menu: B, C, and the "Side Menu Options" overview | side menu | Not chosen |
| Commissaire Home A, uploaded `image.png` (same early design) | `/main` | Superseded |
| Two generated cycling photos | none (artwork) | Not used by the app |

**No design exists for any other screen.**

## Approved designs compared with the app

**In the app, missing from the designs (kept in Modern):** See All list, Try Demo Race, empty states, removal of a
downloaded race, Other Bike Races, start-list template, contact and support, register / sign out, theme
(Light / Dark / Sun), time settings, all 8 languages (designs show EN / עב), app version.

**In the designs, not in the app (not built):** bottom navigation, Messages, Profile, Live Timing and Officials
shortcuts, Manage Officials, Offline Sync page, Broadcast Studio and Advertising Studio entries, rider history and
the 10-year archive, photo button on cards, "Judge →" shortcut, public archive with PDF / CSV downloads,
"Registration Open".

## Proposed order (follows a race day)

| # | Screen | React screen | Notes |
|---|---|---|---|
| 02 | Race page: header, tabs, Race overview (wave cards) | `race/[id]/page.tsx`, `raceMode/RaceMode.tsx` | The frame every later race screen sits in |
| 03 | Check-In | `raceMode/CheckIn.tsx` | |
| 04 | Start | `raceMode/StartManager.tsx` | |
| 05 | Live: cards and keypad | `heat/[heatId]/page.tsx`, `rapidEntry/` | Most sensitive: colours, contrast and speed are field-tuned. Presentation only |
| 06 | Board | `raceMode/LiveBoard.tsx`, `board/BoardPage.tsx` | |
| 07 | Results and standings | `results/`, `standing/[heatId]/page.tsx` | |
| 08 | Public spectator page (not TV) | `share/SharePage.tsx` | Shares code with Race TV: TV must stay untouched. Broadcast Studio changes `share/**` |
| 09 | Race setup: Info, Schedule, Categories, Riders, Map, import | `info/`, `schedule/`, `categories/`, `riders/`, `components/csv/` | Large; one screen per approval |
| 10 | Account, invitation, trial, Team | `live/AccountPage.tsx`, `InvitePage`, `TrialPage`, `team/TeamPage.tsx` | |
| 11 | Landing, Contact, Terms, Privacy | `app/page.tsx`, `contact/`, `terms/`, `privacy/` | |

Not planned: Race TV (excluded), legacy `/login`, `/otp`, `/loginerror`, and `/landing2`.

For each screen: three Stitch alternatives, owner picks, then Modern is built beside Classic, previewed locally and
tested.

## Open point for Screen 02

The Appearance switch lives in the My Races side menu. Other screens will read the same saved setting.

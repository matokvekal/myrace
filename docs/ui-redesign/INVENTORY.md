# TASK-003: Stitch inventory and proposed order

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

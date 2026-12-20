# Screen 04 — START and rider staging: analysis

Presentation only. All logic stays in `raceMode/StartManager.tsx`; Classic does not change.

## What the judge sees today
The only reachable layout is the `simple` one, inside the wave's bottom sheet (`RaceMode` → `RaceSheet` →
`StartManager simple`). Screenshots: `current/` (Modern and Classic, 390x844).

| Part | Content and actions |
|---|---|
| Sheet header (`RaceSheet`) | drag handle (half / full), back, wave number, start time, state chip, categories, riders, started time, close |
| Check-In summary | checked / total, progress bar, "N not checked in yet"; opens Check-In |
| Start group card | time or "No time", rider count, categories with colour dots, state: not started / standing (countdown) / started |
| Problems on a card | "N riders not checked in" + **Fix**; no laps; bib problems; no riders. Start is blocked |
| Before the start | **Start Now**, **+1 Minute** |
| After the start | "Started HH:MM:SS", **Finish** with inline confirm (says how many are still out) |
| Finished | "Finished · started HH:MM:SS" |
| Countdown dock | seconds, start number, bar (green > 30 s, amber ≤ 30, red ≤ 10), **Start Now**, **Pause / Resume**, **Cancel** |
| "Cannot Start Race" window | the list of errors |
| Another wave running | banner "Go to Wave N"; `WaveBlockedNotice`: Back to Race, Go to Active Wave, start anyway + confirm |
| Empty | "No categories in this wave." |
| Race screen | `LiveWindowWarning` (24 h window) |

## Weak points of the current design
- Check-In, header and cards use small, pale grey text (rider counts, categories line); hard to read in sun.
- Every start looks equally important: three identical **Start Now** buttons. Nothing says which start is next.
- Red edge and pink fill on every not-started card reads as an error, so a real problem does not stand out.
- A blocked **Start Now** is only slightly paler than an enabled one.
- Plain white cards and thin outlines; not the approved Modern Metallic language of Race and My Races.
- The Finish confirm is squeezed into one line with two small buttons.

## Must not change
- `validateGroup` (laps, bibs, riders, Check-In), `startGroup` (one wave at a time, confirmed overlap,
  `freezeDerivedWaves`, riders read from the store, `startRiderPatch`), `endRace`.
- Permission gates (`canOnScreen`), `data-start-state`.
- Test ids used by tests and the Training Simulator: `simple-start-group`, `start-all`, `finish-start-group`,
  `confirm-yes`, `wave-blocked-notice`, `wave-overlap-*`, `other-wave-banner`, `sheet-backdrop`.

## Found during the study
The non-`simple` layout of `StartManager` (wave clock header, Add Start Group, time adjustment ±30 s,
Manage Categories drag and drop, Start All, per-category Finish) is not rendered anywhere in the app. It is
not part of this redesign. Removing it is the owner's decision.

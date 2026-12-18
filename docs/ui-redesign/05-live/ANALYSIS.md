# TASK-008: LIVE registration screens (Screen 05), study of current behaviour

Studied 2026-12-04 on `feature/screen-03-check-in` (base `18e6f6e`, 1.2.1-rc.24). Screenshots: `current/`, taken from the
demo race in a headless browser with the cloud API disabled. Emulation only: no real phone, no sunlight, no shared race.

**No LIVE production code changes before the owner approves a design.** A redesign must keep everything below.

## 1. Sources
`race/[id]/heat/[heatId]/`: `page.tsx`, `useLapRecording.ts`, `liveQueue.ts`, `useJokerQueue.ts`, `useRecapMode.ts`,
`useUciAlerts.ts`, `RiderLiveModal.tsx`, `RiderLookupModal.tsx`, `FinishWaveModal.tsx`, `JokerResolveModal.tsx`,
`rapidEntry/*`. Cards: `categories/racingRider/`, `categories/finishRider/`. Log: `components/voice/RiderActionLog.tsx`.
Settings: `components/raceSetup/RaceSetupSettings.tsx`.

## 2. Registration paths (all record through one engine, `recordLap`)
| Path | How | Notes |
|---|---|---|
| Cards (button mode) | Single tap on a rider card | Waits 300 ms to rule out a double tap; the lap time is the first tap |
| Keypad | Type the bib on screen | 10 layouts (section 4) |
| Physical keyboard | Digits, Enter, Backspace, Escape (keypad mode) | Ignored while a dialog or the layout preview is open |
| Joker (opt-in) | Tap stamps time only; the bib is assigned later | Lap is backdated; the Joker button sits in the hidden entry row (section 7) |
| Voice (opt-in, experimental) | Spoken bib | Assist mode (list only, default) or auto-record; 30 s cooldown per bib |
| Cards bib field | Type a bib + Enter | Hidden by `SHOW_CARD_INFO_INPUT = false` |

Mode switch: Cards | Keypad tabs or a horizontal swipe, remembered per race.

## 3. Rules that must not change
- Minimum lap interval per race (default 60 s); a card ignores taps during it. RECAP raises it to 6 min, ends after 30 s idle.
- 500 ms same-rider double-tap guard; DNF / DSQ / DNS, finished, ignored-wave and no-permission riders record nothing.
- A category whose flag is out finishes riders on their next crossing; first-finish-all-finish phases (bell, flag).
- **Board hold** (1/2/3/5/10 s, default 2): tapped cards stay put with a green ✓, then all move together; forced flush at
  3x the hold (min 10 s). **Card cover** (10 s / 30 s / 2 min / 4 min): washed-out card.
- Card order is shared by all devices (not crossed first, then oldest arrival). The search box never reorders.
- **Undo:** Rider Log (cancel button shown 20 s, allowed until 30 s), rider modal "Revert Last Lap", keypad history X
  (two taps, 3 s arm, latest lap only). Shared races: 30 s server window; later corrections happen in Results.
- Manual "Finish Race" per rider, with Redo after an undo. UCI 80% / LAPPED: alert only, the commissaire decides.
- Offline first: IndexedDB + outbox; the action log, Jokers and keypad history are kept per wave.

## 4. Keypad
**Layouts:** 5 shapes x 2 digit orders, chosen in Race Setup → KEYBOARD (practice preview, per device). 0 is the bottom
key; there is no Backspace or Clear key on screen.

| ID | Shape (1 2 3) | ID | Same shape, 3 2 1 |
|---|---|---|---|
| A1 | Original (default): tall Enter right | B1 | `keypad-B1.png` |
| A2 | Compact: smaller pad, Enter right | B2 | `keypad-B2.png` |
| A3 | Enter left | B3 | `keypad-B3.png` |
| A4 | Enter left, compact | B4 | `keypad-B4.png` |
| A5 | Enter on top, wide | B5 | `keypad-B5.png` |

**Bib matching** (current wave's riders): complete → recorded at once; ambiguous (1 while 18 exists) → orange display,
Enter required; prefix → waits; impossible → red entry after 500 ms. Haptics: short = recorded, double = refused.
**Results:** `n LEFT`, `FINISH`, `UNDONE`, `WAIT ns`, `DOUBLE`, `WAVE n`, `UNKNOWN`, `NO START`, `DOUBLE BIB`,
DNF/DSQ/DNS, `NO ACCESS`, `IGNORED`. Result flash 700 ms. History 300 rows; ▲▼ reorder the list only.
**Layout:** history, large display, pad. Zoomed tablets and landscape put history beside the pad.

## 5. Cards
- Card: category colour (ink picked by contrast), bib, laps `n/N`, category position with podium tint, `n LEFT`,
  last lap, since-arrival clock, pace ring (30 s steps; green on pace, red overdue), bell, flag, ON TRACK ribbon,
  80% / LAPPED badge, green ✓, cover.
- Around it: wave clock, Log, Find a rider (read-only, all waves), wave selector, Finish Wave (type FINISH),
  Racing count, still-on-track count, fastest / average lap, category filter with counts, other-running-wave buttons,
  Unresolved Jokers, Finished / out cards, Redo finish, recorded-bib chips, sync status (shared races).
- Double tap: rider modal (stats, lap history, note, Revert, Finish Race, DSQ · DNS · DNF, UCI remove/reinstate, Clear).
- Wave stopped: clock frozen; "Clear board" is view only.
- Skins: Classic and PRO. Themes: light, dark, contrast (sun). The keypad follows the theme with its own tokens.

## 6. How judges use it (from project notes and the code, not observed by Claude)
A bunch of about 20 riders arrives together; one commissaire shouts bibs, another types or taps. That is why the board
freezes during a burst, the keypad auto-submits unique bibs, and the Joker exists. Outdoors, bright sun, one thumb.
**To confirm with the owner:** phone or tablet more often; one-handed or two; gloves; which keypad layout is used.

## 7. Hidden today
Wave-info chip, RECAP toggle and the entry row (Joker · Bib) are hidden by `SHOW_CARD_INFO_INPUT = false`. So RECAP and
new Jokers cannot be started from the screen even when Joker is enabled. A design must keep a place for them.
**Owner decision:** show them again, or keep them hidden.

## 8. Problems seen in the screenshots (current app, not fixed)
1. Ambiguous bib at 390 px: the `↵ bib · name` hint is cut off under the digits (`keypad-state-ambiguous.png`).
2. 320 px wide: `Wave 1 · time` overlaps the Keypad tab (`keypad-phone-small.png`).
3. Phone landscape 844x390: the 0 key is cut off (`keypad-phone-landscape.png`); verify on a real phone.
4. History rows: name, time and status are small and pale for sunlight; the X and ▲▼ targets are small.
5. Keypad result display is empty most of the time; the confirmation lasts only 700 ms.
6. Cards: lap and time text inside the dark panel is very small; the contrast theme changes the cards little.

## 9. Design goals for the proposals
Speed first (no added taps, no animation that delays input), unmistakable recorded / refused feedback, sunlight
contrast, keys as large as the screen allows, undo reachable but hard to hit by accident, all information kept.

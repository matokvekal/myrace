# LIVE Cards mode: every visual state and interaction (from the code)

Studied 2026-12-04. Sources: `racingRider/` (tsx + css), `finishRider/`, `jokerCard/`, `components/ui/BibBadge.tsx`,
`components/voice/` (RiderActionLog, DetectedNumbers, VoiceIndicator), `heat/[heatId]/` (page, modals, hooks),
`shared/race/finishPhases.ts`. **A design must show every row below. No logic or visibility rule changes.**

## 1. Rider card, content
Bib (category colour is the whole card; if the rider or category has bib colours, the bib is a plate in those colours,
`—` when no bib) · "finish: n/N" · category position (gold / silver / bronze tag for 1–3) · "n left" · last lap time ·
time since last crossing (ticks every second). Ink on the colour is dark or light by contrast. Not started: `00:00 00:00`.

## 2. Rider card, states (they combine)
| State | Looks like today | When |
|---|---|---|
| Pace border + arrow | Green line drawn clockwise from top-centre, round marker with a triangle at its tip (30 s steps) | Started and has a previous lap |
| Overdue | Border complete; marker back at top-centre turns **red** | Elapsed ≥ own last lap |
| Bell | Yellow bell top-right | Phase "bell" (own or group bell) |
| Finish flag | Pink/black chequered flag top-right | Next crossing finishes the rider |
| Last / finished text | "n left"; yellow on last; green "Finished" | Phase |
| Pressed / cooldown | Card shrinks; single tap does nothing, double tap works | Minimum lap interval (race setting; 6 min in RECAP) |
| Recorded, waiting | Washed-out + green ✓ top-left | Until the board hold moves it |
| Covered | Washed-out, no ✓ | Card cover time (10 s – 4 min) |
| Tap flash | Short glow in the category colour | Last tapped card |
| ON TRACK | Amber outline + "⚑ ON TRACK" strip | Category ended, rider still out (sinks to the bottom) |
| 80% / LAPPED | Red outline + red badge top-left, 4 pulses | UCI rule enabled for the category |
| Podium | Gold / silver / bronze position tag | Category position 1–3 |

## 3. Finished / out card (bottom section)
Bib, chequered flag, `FIN` (or `80%` / `LAPPED` when removed under UCI), laps, `P n`, total time. `DNF` / `DSQ` / `DNS`:
greyed and faded, no flag or position. Order: finishers by position, then DNF, DSQ, DNS.

## 4. Joker card ("Unresolved" section)
Bike icon, "? Unknown Rider", `#n · HH:mm`, ticking time since the tap. Tap → resolve dialog (bib, live name preview,
Save, Delete with second tap). Refused if that rider has a newer crossing. Persisted per wave.

## 5. Screen around the cards
Mode tabs · sync status (dot, warning + count, refresh; shared races) · RECAP banner · Log button with count · wave
clock (frozen when stopped) · Redo finish `n` · Find a rider · wave selector (running / done dot) · Finish Wave
(disabled before start) or "Wave n · Finished" · "Racing (n)" · "· n filtered" · "⚑ n still on track" · fastest and
average lap (pulses on a new fastest) · Filter · "Wave n is still racing →" buttons · Finished (n) · Unresolved (n) ·
recorded-bib chips (3 s) · mic, voice indicator, voice list (voice enabled) · "Clear board" (wave stopped) · empty
messages: no waves / no categories / no riders / race not started · toasts (wait n s, no permission, ignored wave).

## 6. Registration LOG
Log button (badge = entries) → sheet on phones, anchored panel on wide screens. **Arrival** view: row number, colour
dot, name, club, time, source (tap / keypad / voice), last lap | since arrival, bell (2 left) or flag (1 left), `n/N`
or `FINISH` or `DNF/DSQ/DNS @ n/N`. **Bib** view: one block per rider with a lap table (lap, lap time, total,
arrived). Search by name or bib. Undo: countdown ✕ button for 20 s, then a "Cancel <name>?" confirmation (30 s limit).

## 7. Gestures
| Gesture | On | Result |
|---|---|---|
| Single tap (decided after 300 ms; lap time = tap moment) | racing card | Record a lap |
| Double tap | racing or finished card | Rider actions: stats, lap history, note, Revert Last Lap, Finish Race, DSQ · DNS · DNF, 80% / LAPPED remove or reinstate, Clear |
| Tap | Joker card | Resolve |
| Horizontal swipe | page | Cards ⇄ Keypad |
| Enter in bib field | bib field | Record that bib |

## 8. Visibility and offline
Cards show only for categories that have started. Order is shared between devices; typing never reorders; the board
freezes during a burst. Off-screen cards stop ticking. Everything records offline; the log and Jokers persist per wave.
**Hidden today** (`SHOW_CARD_INFO_INPUT = false`): wave-info chip, Joker button, bib field, RECAP toggle. The owner
asked to preserve Joker and RECAP, so proposals show them; **whether the build un-hides them needs the owner's yes.**

## 9. Skins and layouts
Classic and PRO (gloss, italic pink lettering, deeper panel). Themes light / dark / contrast. Today a card is about
76 x 100 px: 4 columns on a 390 px phone.

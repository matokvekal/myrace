# LIVE audit: every component and state, and how the four Cards styles show it

2026-12-05. Behaviour details: `CARDS-STATES.md`. Styles: **S** Sunlight (default), **N** Night, **M** Metallic Plates,
**O** Original. "S/N/M" below means restyled by `heat/[heatId]/liveCards.css`; O is never touched by that file.

**Check column:** `seen` = looked at in a screenshot of the real app (demo race, cloud off) · `test` = covered by a
browser or unit test · `code` = the markup is shared and styled or inherited, **not yet looked at**.

## 1. Rider cards
| Item | S/N/M | Check |
|---|---|---|
| Category colour, bib colour plate, "—" | Colour kept; larger Barlow figures; M puts the bib on a white plate with a colour footer | seen (colour, plate) · code (bib colours, "—") |
| Green position border and arrow, 30 s steps | Same SVG, thicker stroke, matched corner radius | seen · test |
| Overdue (red marker) | Unchanged marker | code |
| Lap indicator "finish n/N", "n left", yellow Last, green Finished | Blocks of solid colour | seen (n left, last) · code (Finished) |
| Category position and gold/silver/bronze | Medal colours untouched | seen |
| Bell, finish flag | Corner chips | seen · test |
| Last lap, since-crossing clock | Same values | seen · test |
| Recorded ✓ and washed out; board hold; move down the list | Unchanged behaviour | seen · test |
| Card cover, minimum-lap cooldown, tap flash | Unchanged | test (cover, cooldown) · seen (flash) |
| ON TRACK, 80% / LAPPED | Unchanged strips and badges | code |
| Finished / DNF / DSQ / DNS cards | Restyled card, same order | test (DNF and back) · seen (DNF, DSQ, finished; faded cards are dim in Night) |
| Joker card | Restyled; same content and timer | seen |
| Classic and PRO skins | Both kept; PRO keeps its lettering and chronometer | seen |

## 2. Screen around the cards
| Item | S/N/M | Check |
|---|---|---|
| App header, race name, LIVE chip, clock | Restyled while Cards is open | seen |
| Cards / Keypad tabs, swipe | Restyled tabs; gesture unchanged | seen · test (tabs) · code (swipe) |
| Sync dot, warning, refresh, not-applied list | Not restyled (shared races only) | code |
| Race timer (frozen when stopped) | Restyled; PRO chronometer unchanged | seen · code (frozen) |
| Log button and badge, Find button, wave selector | Restyled | seen · test |
| Finish Wave button, "Wave n · Finished" tag | Button keeps its own colours | seen · test |
| Racing count, filtered, still on track, fastest / average | Restyled chips | seen · code (filtered, still on track) |
| Filter button and category panel | Restyled | seen |
| "Finished" and "Unresolved" headers, other-wave buttons | Restyled | seen (Unresolved) · code |
| Clear board and its confirm | Dialog restyled | seen |
| Empty messages | Restyled | code |
| Toasts, bib warning | Not restyled | code |
| Bottom navigation | **Live has none.** Controls are at the top; the only floating control is the mic | seen |

## 3. Windows and dialogs
| Item | S/N/M | Check |
|---|---|---|
| Rider window (double tap): stats, lap history, note, Revert Last Lap, Finish Race, DSQ · DNS · DNF, Clear | Surface restyled; status colours unchanged | seen · test (revert, DNF, Clear) |
| UCI remove / reinstate buttons | Colours unchanged | code (test `uci-rules`) |
| Rider Log, Arrival view, undo countdown | Restyled; undo stays red | seen · test |
| Rider Log, Bib view | Restyled | seen |
| Rider Log search, "Yes, Cancel" confirm | Restyled | code |
| Find a rider | Restyled, white bib plates | seen · test |
| Finish Wave (type FINISH) and celebration | Restyled | seen · test |
| Joker resolve | Restyled | seen |
| Wave info sheet (hidden today) | Restyled | code |

## 4. Auxiliary controls
| Control | Today | In the redesign |
|---|---|---|
| Joker request button, bib field | **Hidden** (`SHOW_CARD_INFO_INPUT = false`): a judge cannot request a Joker | Stays hidden; styled for when it is shown. Preview can force it |
| RECAP toggle | Hidden by the same flag; banner restyled | Stays hidden |
| Joker cards and resolve | Shown when Jokers exist for the wave | Restyled |
| Mic, voice list, detected bibs | Only when voice is switched on | Mic and list buttons restyled, active and inactive; detected box and permission window not restyled |
| Vision (camera/video) | Does not exist | Empty slot `data-live-slot="vision"` in the tab bar: takes no room, shows nothing |
| CAM / MIC device status | Does not exist | Empty slot `data-live-slot="devices"`, same place |

Slot contract: one icon-sized item each (28 x 32 px). In Keypad on a phone, when a slot is in use the two tabs show
icons only so everything fits at 320 px.

## 5. Keypad
Unchanged by this work except the two empty slots. **The Stitch keypad designs (A Sunlight, B Night) are not built.**

## 6. Functional equivalence (2026-12-05, local, cloud off)
- Unit tests: 155 files, 1191 passed on the final code; typecheck and build pass.
- `tests/live-cards-styles.spec.ts`: the same workflow (five rapid taps, board hold, minimum lap, LOG undo, Revert,
  DNF and Clear, Find, Keypad and back, Finish Wave) gives identical results in all four styles; switching style from
  the side menu keeps laps and LOG.
- 18 existing browser specs run once per style: Night and Metallic 72 passed, 4 skipped; Sunlight 71 passed, 1 failed;
  Original 71 passed, 5 failed. Skipped = hidden Joker row among others.
- The failures: `wave-overlap` "confirmed start" is intermittent in Original too (3 of 18 repeats; Sunlight 2 of 18),
  cause not investigated. The 4 `live-window-expired` failures (Original run) need a server-mode build this setup does
  not have; they were left out of the other three runs.
- Not run: guest, cloud and sync specs (need a server).

## 7. Known limits and open points
- PRO skin at 390 px: the chronometer covers the Find button. Present in Original too (pre-existing, not fixed here).
- The style choice is per device, and is made in the main side menu, not from the Live screen.
- Sunlight is the default in both the Classic and Modern appearances.
- Hebrew: card order and mirrored text ("LEFT 2") look the same as in Original (the labels are not translated).
- Not tried on a real phone, in sunlight, or with one hand.

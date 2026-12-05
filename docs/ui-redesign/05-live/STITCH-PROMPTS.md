# LIVE (Screen 05): Stitch proposal set

Stitch project "COMMISSAIRE APP UI" (`4899327763075244991`). Current behaviour that must be kept: `ANALYSIS.md`.
**Design only: no LIVE production code before the owner approves. Registration logic does not change.**

## Generation log (2026-12-04)
| Request | Result through the connection |
|---|---|
| A, SUNLIGHT keypad (default model) | Timed out |
| B, night keypad, short (default model) | Timed out |
| K1 keypad, short (Flash-Lite) | Answered, naming "LIVE Keypad Lap Registration — Direction A: SUNLIGHT"; no screen id, files or listing |

**Later the same day:** both keypad screens are listed and downloaded: `stitch/a.png` (SUNLIGHT) and `stitch/b.png`
(NIGHT). Timeouts can still produce screens, sometimes much later.

| Request | Result |
|---|---|
| Cards A, B, C (Gemini 3.8 Flash, 3 parallel) | All timed out; no screen listed after 10+ minutes. Not retried |

**Owner check:** do any Cards screens appear on the web canvas? Local stand-ins: `../../tmp/TMP_live-cards-preview.html`.

## Proposal matrix (what must be designed)
| # | Screen | Variants |
|---|---|---|
| K1–K5 | Keypad shapes A1/B1 … A5/B5 | 5 mock-ups; the 3 2 1 order only swaps the digits |
| C1 | Cards, Classic skin | with Joker, RECAP, bib field |
| C2 | Cards, PRO skin | same content |
| S1 | Keypad states | typing, needs Enter, recorded, refused, too soon, undo armed |
| S2 | Card states | recorded ✓, covered, bell, flag, ON TRACK, 80% / LAPPED, finished, DNF/DSQ/DNS |
| T1/T2 | Tablet portrait / landscape | keypad and cards |
| P1 | Phone landscape (both hands) | keypad |
| O1 | Overlays | rider modal, Rider Log, Find a rider, filter, Joker resolve, Finish Wave, voice list |

Voice and the physical keyboard have no screens of their own: mic and voice list are in C1; keys act on K1–K5.

## BASE (start every prompt with this)
Mobile screen for a cycling race judge app, used outdoors in bright sun while riders cross the line in quick
succession. Registration speed and accuracy matter more than decoration. All text in English. Solid colours, very high
contrast, no pale grey text, no gradients behind text, no animation. Every status is a word or shape, not colour alone.
Nothing moves or resizes while the judge is typing or tapping. Touch targets at least 48 px, keys far larger. No bottom
navigation, no controls beyond those listed. Header: hamburger, "Demo Race", LIVE pill, clock. Tabs "Cards" | "Keypad"
and a compact sync status (dot, warning icon with count).

## DIRECTION (add one)
- **A, SUNLIGHT:** white, near-black ink, one strong blue accent, 2 px rules.
- **B, NIGHT TIMING BOARD:** near-black, white ink, vivid yellow accent.
- **C, GIANT CONFIRM:** the last result is a full-width block, solid green (recorded) or solid red (refused),
  readable at arm's length; everything else is quiet.

## HOLD (add one)
- **One hand, phone:** everything used while riders cross sits in the lower two thirds; header and tabs stay out of
  the thumb's path; Finish Wave is far from the entry controls.
- **Two hands, phone landscape:** keypad under the right thumb, recent entries under the left; all of 0 and Enter
  visible without scrolling.
- **Tablet portrait:** recent entries above, large keypad below; cards in 6 columns.
- **Tablet landscape:** keypad on one side, recent entries beside it, both full height; cards in 8 columns.

## SCREEN: keypad (add one layout)
Recent entries, newest first: up/down arrows, category colour bar, huge bib, name, status chip, time, X undo (two
taps). Rows: 2 Gareth Ashworth FINISH; 51 Ashley Harper 2 LEFT; 999 UNKNOWN; 1 Tyler Brooks WAIT 23s. Very large
input/result display "✓ 51 Ashley Harper · 2 LEFT". "Wave 1 · 00:30:04". No Backspace or Clear key.
- K1: 1-9 and a wide 0, one tall Enter on the right
- K2: smaller, lower pad, Enter on the right
- K3: tall Enter on the left
- K4: smaller, lower pad, Enter on the left
- K5: wide Enter bar above the digits

## SCREEN: keypad states
Six crops of the input/result display and one history row: "14" typing; "1" orange with "ENTER for 1 · Tyler Brooks"
fully visible; green "✓ 51 2 LEFT"; red "✕ 999 UNKNOWN"; amber "51 WAIT 23s"; row with the X turned into "Undo?".

## SCREEN: cards (button mode)
Wave clock "00:30:03", Log button with count, Find a rider, wave selector "1", outlined "Finish Wave 1" away from the
cards. Control strip: JOKER button (bike with ?, badge 2), "Bib" number field, RECAP toggle; when RECAP is on, a banner
"RECAP ACTIVE · 6-minute duplicate check" with "Exit RECAP". Row: "Racing (10)", fastest lap, average lap, Filter.
Grid of 4 columns of large rider cards filled with category colour: huge bib, "5/7", position badge (gold, silver,
bronze), "2 LEFT", last lap, time since crossing, progress border. Below: "Unresolved (2)" Joker cards with running
timers, "Finished (1)". Floating mic and voice list buttons. Recorded bibs shown briefly as small chips.
- C1: flat Classic cards. C2: PRO skin, arcade style, pink lettering on deep colours.

## Positioning ideas to compare (proposals, not decisions)
1. Joker at the lower thumb edge, large; it is used in the middle of a bunch.
2. RECAP separate from Joker and Bib, so it cannot be switched on by a stray tap.
3. The last result stays visible until the next entry (today it clears after 700 ms).
4. Larger history rows with a bigger undo target, fewer rows visible.

## Needs an owner decision before designing
- Joker, RECAP and the bib field exist only in Cards mode (and are hidden today). Showing them in Keypad mode too
  would be new functionality.
- Idea 3 changes how long feedback shows: presentation, but not today's behaviour.

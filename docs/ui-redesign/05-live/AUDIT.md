# LIVE audit: components, states and how each style shows them (release 1.2.1-rc.26)

2026-12-05. Brief: `FINAL-REQUIREMENTS.md`. Behaviour details: `CARDS-STATES.md`. Approved reference: `approved/`.
Styles: **S** Sunlight, **N** Night, **M** Metallic Plates, **O** Original. S/N/M are restyled by
`heat/[heatId]/liveCards.css`; that file never styles O. Defaults: Modern appearance → S, Classic → O.

**Check:** `seen` = looked at in a screenshot of the real app (demo race, cloud off) · `test` = automated test ·
`code` = markup is shared and styled or inherited, **not looked at**.

## 1. Rider cards
| Item | S/N/M | Check |
|---|---|---|
| Category colour, bib, bib colour plate, "—" | Larger Barlow figures; M: bib on a white plate, colour footer | seen · code (bib colours, "—") |
| Green position border and arrow | Same drawing, thicker stroke | seen · test |
| Overdue marker, ON TRACK, 80% / LAPPED | Unchanged elements | code |
| n/N, "n left", Last, Finished | Solid colour blocks | seen · code (Finished text) |
| Category position, medals, bell, finish flag | Same, as corner chips | seen · test |
| Last lap, since-crossing clock | Same values | seen · test |
| Registration ✓, board hold, card movement, cover, cooldown | Behaviour unchanged | seen · test |
| Finished / DNF / DSQ / DNS cards | Full opacity, dashed edge, red status badge | seen (DNF, DSQ) · test |
| Joker card | Restyled, same content | seen · test |
| Classic and PRO skins | Both kept | test (layout, no overlap) · seen (partly) |

## 2. Screen around the cards
| Item | Change (all styles unless noted) | Check |
|---|---|---|
| Header, Cards / Keypad tabs, swipe | S/N/M restyled | seen · test (tabs) · code (swipe) |
| Timer, Log, Find | One row; Find no longer covered by the PRO chronometer or small screens | seen · test |
| Wave selector, JOKER, plug, Finish Wave | One row, never wraps (Finish shows "Finish n" on narrow phones) | seen · test |
| Joker request button | **Now visible** when enabled in Preferences; disabled until riders are racing | seen · test |
| Input plugins (plug) | Replaces the floating mic and voice-list buttons | seen · test (unit) |
| Heard-numbers panel | Opened from the plug menu; has a close button | code |
| Counts, fastest / average, Filter and category panel | S/N/M restyled | seen |
| Sync dot, warning, refresh, not-applied list | Not restyled (shared races) | code |
| Toasts, empty messages, finished / unresolved headers | S/N/M restyled | code · seen (headers) |
| Bib field, RECAP | Stay hidden (`SHOW_CARD_INFO_INPUT = false`) | code |

## 3. Windows and dialogs
| Item | Notes | Check |
|---|---|---|
| Rider window, race running | DSQ and DNF first (DNS only before the wave starts), UCI actions, Clear, Revert Last Lap, Finish Race; stats, history and note under **MORE** | seen · test |
| Rider window, race over | Lap history, times and note shown at once; corrections as before | seen · test (unit) |
| UCI remove / reinstate | Same rules and confirmations | test (`uci-rules`) |
| Rider Log (Arrival, Bib), undo | Restyled; undo stays red | seen · test |
| Log search, "Yes, Cancel", wave info sheet | Restyled | code |
| Find a rider (read-only) | Restyled | seen · test |
| Finish Wave (type FINISH), celebration, Clear board | Restyled | seen · test (finish) |
| Joker resolve | Restyled | seen · test |
| LIVE menu → Race Setup | Holds LIVE Cards Style, also in the main side menu | seen · test |
| Microphone permission window | Restyled | code |

## 4. Keypad
All five layouts and their behaviour are unchanged; the plug sits in the tab bar. S and N follow the Stitch keypad
designs (`stitch/a.png`, `stitch/b.png`) in colour, rows, keys and Enter; **M has no approved picture** and was derived
from the Metallic cards; O keeps its theme-following look. Listening is Cards-only, as before; in Keypad the plug menu
has the settings and a "Go to Cards" button. Seen: Original layout (S, N, M, O). Test: `rapid-entry` unit tests.

## 5. Checks run for the release
See `docs/CURRENT_STATE.md` (results and known failures).

## 6. Known limits
- Not tried on a real phone, in direct sunlight or one-handed; no device testing of the microphone.
- Joker, bib field and RECAP wording and the voice window are not translated in every language; new plug strings exist
  in Hebrew and fall back to English elsewhere.
- Hebrew mirrored text on cards ("LEFT 2") looks the same as before (pre-existing).
- The style choice is per device.
- Empty `data-live-slot="vision" | "devices"` places stay in the tab bar and show nothing.

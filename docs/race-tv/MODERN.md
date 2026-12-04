# Race TV: Classic and Modern

`/share/<token>?view=tv`. Classic is the default. Modern is chosen in TV settings (gear in the bar that appears on
pointer use) or with `layout=modern`. Code: `src/app/share/broadcast/` (`modern/` is loaded only when chosen).

**Look:** approved 2026-12-04, see [APPROVED-DESIGN.md](APPROVED-DESIGN.md). Do not change it without approval.

## Settings

| Setting | Values | Link parameter | Applies to |
|---|---|---|---|
| Layout | classic, modern | `layout=` | |
| Theme | default, premium, outdoor, night, contrast | `theme=` | both |
| Animation | static, smooth, dynamic | `animation=` | Modern |
| Pace, Transitions, Rider Spotlight | | `spotlight=` | pace and transitions both, spotlight Modern |

Stored on the device (`commissaire.tvSettings.v1`); a link parameter wins. Changes apply without a reload.

## Modern rules

- At most 3 categories per page and 6 riders per category. More categories paginate; riders are never paged.
- Reserved zones, measured before the leaderboard: side column (rundown, partners or race facts, QR), partner strip
  above the ticker (only while partners are configured), continuous ticker.
- AUTO airs every page of a scene before the next scene (Classic too).
- Lap context and "final lap" use the official bell/flag rule (`shared/race/finishPhases`).
- Battles (presentation only): same lap, gap ≤ 5 s for 1st (1–2) or podium (3–4); "closing" when a gap of ≤ 15 s
  shrank by ≥ 3 s since the previous update. Thresholds in `modern/story.ts`.
- Rank changes are compared with what the category last showed (up to 90 s ago). Rankings are never recalculated.

## Daylight colours

Modern is read outdoors. Colour tokens are central: dark in `modern/modern.module.css` `.root` (also "Premium Sports"),
"Outdoor High Contrast" in `core/themes.ts` (`MODERN_OUTDOOR`; Classic keeps its own values). Solid surfaces, white or
near-black text, race signals as filled blocks, category colour unmixed. Primary race information keeps at least 7:1.
The LIVE badge is a status mark and is lower (about 5:1) to stay vivid. Stale data is announced, never dimmed.

## Screen changes

`modern/StageTransition.tsx`, 500 ms, stage only: another page slides sideways, another scene rises and fades in. Off
with the Transitions setting or reduced motion. New data never restarts a transition.

## Overall classification (both layouts)

`model/overall.ts`: no Overall on TV for cross-country. The race's free-text Type decides when it names a format
(XC/XCO/XCC: none; XCM, marathon, road, gravel, criterium: yes); otherwise Gravel has one and MTB (the default) does not.

## Partners and advertising

The shared engine (`docs/advertising.md`). Modern places `TV_SIDE` in the partner zone, `TV_PARTNER_STRIP` above the
ticker, plus `TV_HEADER`, `TV_TICKER`, `TV_RESULTS_SPONSOR` and `TV_FULLSCREEN`. A campaign may set `partnerType`
(federation, club, organizer, sponsor) for its label. Nothing is configured in production.

## Rider Spotlight

Off by default; public data only. Photo, biography and achievements are optional inputs with no data source yet.

## Local preview (development builds only, simulated data, no server)

`npm run dev`, then:

| Preview | URL on http://localhost:3000 |
|---|---|
| Modern, automatic | `/share/demo?view=tv&sim=3&ads=demo&layout=modern` |
| Classic, same data | `/share/demo?view=tv&sim=3&ads=demo&layout=classic` |
| 1 / 3 / 6 / 9 categories | `…&sim=1`, `sim=3`, `sim=6`, `sim=9` with `&tab=live` |
| Animation modes | `…&tab=live&animation=static` / `smooth` / `dynamic` |
| Faster changes | `&step=4` (seconds between line crossings) |
| Results / Before / Between | `&phase=finished` / `before` / `between` |
| Outdoor theme | `&theme=outdoor` |
| Spotlight with sample content | `&spotlight=demo` |

A real race: use its share token instead of `demo` and drop `sim`.

## Assets

Logo: `src/app/assets/tv/logo-shields.svg` (see APPROVED-DESIGN.md). Development builds only: `logo=cubes` previews 05. Fonts: `@fontsource-variable` packages,
SIL OFL 1.1, notices in `public/licenses/fonts-OFL.txt`.

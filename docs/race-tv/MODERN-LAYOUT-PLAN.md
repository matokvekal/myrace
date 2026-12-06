# Race TV "Modern" layout — analysis and implementation plan

Status: **proposal for approval. No code changed.** Baseline `1.2.1-rc.20` (`6490fce`), 2026-12-03.
Inputs: `Tv-New_design/` (design system, 6 HTML screens, logo, zip copy of the same files) and the current code
(see `DESIGN-HANDOFF.md`). Classic stays exactly as it is and stays the default.

---

## 1. What the export contains

| Screen | Target | Notes |
|---|---|---|
| Live, 1 category | 1920×1080 | Fits. Full columns, rundown, QR, ticker |
| Live, 2 categories | 1280×800 | **Laid out 1024 px tall** |
| Live, 3 categories | 1024×768 | **Laid out 1024 px tall** |
| Spotlight | 1920×1080 | Portrait image is a remote link and did not load |
| Spotlight | 1280×800 | **1024 px tall**; same broken portrait |
| Spotlight, no photo | 1024×768 | **1024 px tall** |
| Logo | 1264×848 | Named `.jpeg`, is a PNG; opaque dark background, no transparency |

The zip lists the same files and sizes as the folder. The design system refers to `components/*.html` sheets that are
**not in the export**.

---

## 2. Findings

### 2.1 Inconsistencies in the design

1. **Tablet screens do not fit.** Each has `min-h-[1024px]`, so at 800 / 768 px tall the **ticker and QR code are off
   screen**. The vertical budget on tablets has never been shown; we must design it. By my estimate 10 rows still fit.
2. **QR too small on tablets:** 56–64 px. Plan: at least 112 px.
3. **Rows and columns differ** between the document and the screens (4:3: document says 6–8 or more, screen shows 6;
   16:10: document allows total time on 2 categories, screen omits it).
4. **Text floor of 12 px** is too small for 3–10 m viewing.
5. **Three themes are named, two are defined.** "Modern Cycling" has no colour values. No light screen is drawn.
6. **Bumper timing** is given as ~2.0 s, 900 + 900 ms, and a 2.0 s post-bumper.
7. **Category colours** in the screens are brand colours. We keep the race's real colours.
8. **Full RTL mirroring** is specified, but a race has no language setting. See decision D6.
9. **Logo** wordmark is unreadable at header height (48 px), and the dark box will not work on a light theme.
   It also differs from both marks already in the app (cube on TV, `public/logo.png` elsewhere).

### 2.2 Shown in the design, not supported by data

| Design element | Why | In Modern |
|---|---|---|
| "ISR NAT CHAMP" badge, "National Champion 2025" | no field | removed |
| Rider photo | not sent to the public screen | bib crest fallback |
| Age, career victories, biography | no field | removed |
| "CAT A" code | no field | category name only |
| "Timing by Commissaire Pro", "Automatic telemetry" | untrue: judges time the race | removed |
| "CH 01 · FHD", "1024×768" labels | mock-up annotations | removed |
| Spotlight sponsor, per-category live sponsor | no such placement | not in first version |
| 240×600 side banner | `TV_SIDE` is 14×5 em | reuse `TV_SIDE` in the sidebar |
| 4K sector splits | no field | removed |
| Sample riders and brands (Shimano, Garmin) | demo content | never hardcoded |

**Supported by existing data:** position, position change (existing trend logic), bib, names, **team**, flag, laps /
category laps, race time, gap incl. lap deficit, status, removal labels, per-lap times, category colour, riders count,
"leader on lap x/y".

### 2.3 Missing from the design

Race schedule · Results with podium and approval states · Before race · Coming up next · Wave results · No active wave ·
Overall leaderboard · 4–6 category grid and 7+ paging · Data delayed / updates ended · Fallback card · Commercial break ·
Bumper artwork · TV settings panel · Hebrew layout · light theme.

These will be derived from the design system. They are my design choices, so you may prefer to ask Stitch for
**Results, Race schedule and Coming up next** first.

### 2.4 Gaps in the current code

| Need | Today |
|---|---|
| Rundown ("LIVE 1/3, RESULTS 2/2") | The engine knows scenes only; each screen keeps its own page number privately |
| TV settings | None; only URL parameters and an auto-hiding button bar |
| Layout choice | `BroadcastView` has one layout; `theme` changes colours only |
| Header, ticker, QR, sponsors as layout zones | QR, ticker and side slot float over the content |
| Panel, results and schedule page logic | Partly inside React components |
| Configurable durations | Dwell and scene transition yes; page times are constants |

---

## 3. Architecture

```
share/broadcast/
  settings.ts          layout, theme, motion; URL > this device > default (classic)
  model/               pure, shared by both layouts: live panels, result pages,
                       schedule pages, header state, rundown
  core/                existing engine, scheduler, snapshot, ticker (extended, not replaced)
  layouts/
    registry.ts        { classic, modern }
    classic/           today's views, unchanged output
    modern/            lazy-loaded: shell, header, rundown, ticker, live, race, results,
                       up next, spotlight, tokens, fonts
```

### Reused as is
`usePublicRaceFeed`, `rankLive`, `rankRiders`, `summarizeWaves`, `useLiveTrend`, `useRankFlip`, `panelPages`,
`panelGrid`, `buildPlaylist`, `buildTicker`, `buildSnapshot`, `ShareQr`, `RaceClock`, `NextWaveCallout` timing rules,
`removalLabel`, `feedFreshness`, `AdSlot`, interlude state machine, bumper registry, wake lock, controls.

### Moved into `model/` (Classic then calls the same functions)
Panel building from `BroadcastLiveByCategory`, page building from `BroadcastResults`, `timelinePages` from
`BroadcastRace`. This is the one change that touches Classic files; its output must not change.

### Layout and theme are separate
- `layout=classic|modern`, `theme=default|night|contrast|outdoor`.
- `default` means "the layout's own palette": Classic navy, Modern slate (Premium Sports).
- `night` and `contrast` override the same `--tv-*` variables in both layouts.
- `outdoor` (light) needs Classic's hard-coded white overlays turned into variables, so it comes last (decision D3).

### TV settings
A gear in the existing auto-hiding bar opens: Layout · Theme · Speed · Rider Spotlight (off). Stored on the device
only. `?layout=modern` in the link wins, for TVs that forget storage. No API or database change.

### Configurable durations
`BroadcastConfig.motion`: scene transition 350 ms, ticker flip 300 ms, bumper wipe 900 ms, live page 10 s, results
page 6 s, spotlight 10 s. Presets in settings (Normal / Slow / No motion); reduced-motion always wins. Classic keeps
its current values.

### Rundown and page-aware rotation
A pure function turns the existing playlist into `[{scene, label, categories, page, pages, durationMs}]`. Modern airs a
scene until **all its pages** have shown, so the sidebar is truthful and results are not cut off. The engine gains an
optional page-count input; without it behaviour is today's. Long groups collapse to one row ("RESULTS 4/13").
A pinned `tab=` link shows only that screen's pages.

---

## 4. Modern layout rules

### Responsive (readability first)

| Screen | Categories per page | Rows | Columns | Sidebar |
|---|---|---|---|---|
| 4:3 tablet (1024×768) | up to 3 | 5–10 | pos, bib, rider, gap | compact, ~172 px |
| 16:10 tablet (1280×800) | up to 3 | 5–10 | + laps; + total time with 1 | compact, ~200 px |
| Full HD | up to 6 | 5–10 | full; fewer as panels narrow | ~256 px |
| 4K | same as Full HD, 2× | | | |

- The number of panels is decided by **measured room**: if a rider name would be cut or fewer than 5 rows fit, show
  one panel fewer and add a page.
- Proposed floors: names 18 px on tablets and 22 px on Full HD; secondary text 14 px.
- Initial + surname ("D. Cohen") only when the full name does not fit, and never for names we cannot split safely.
- Hebrew names: isolated direction, aligned with the other names, not thrown to the far edge.
- Compact sidebar: one line per item, only the active one expands; QR stays ≥112 px.
- Header, ticker, sidebar and sponsors are real grid areas: **nothing floats over data**. Empty areas collapse.

### Category colour
Real colour as a 6 px bar, tag and ~8 % header wash. Tag text black or white by contrast. Very dark colours get a thin
light outline so they stay visible; the colour itself is not changed.

### Fonts
Space Grotesk, Geist, Geist Mono and Heebo (Hebrew), self-hosted through `@fontsource` packages, as Bungee already is.
They are published under the SIL Open Font License; I will check the licence file in each package before adding it and
ship the notices. Loaded only by Modern, Latin and Hebrew subsets, no Google Fonts or CDN requests. Material Symbols
and Tailwind are not adopted: icons come from `lucide-react`, styles from CSS modules.

### Logo
Added as a new Modern-only asset; the Classic cube is untouched. Best from you: **SVG or transparent PNG, with a
mark-only version**. Without it I will crop the mark from the export and set "COMMISSAIRE" as text.

### Ticker, advertising, bumpers
- Same `buildTicker` items, shown one at a time with a type tag (race update, next wave, results, sponsor).
- Existing placements: `TV_HEADER` in the header, `TV_SIDE` above the QR, `TV_TICKER` as sponsor messages,
  `TV_RESULTS_SPONSOR` under results. Off by default, no empty holes. Interlude rules unchanged.
- Modern bumper: new renderer registered through `registerBumperRenderer`, with the new logo. Classic keeps its own.

### Rider Spotlight
An independent scene and component, registered but **off by default** and not in any phase order. Real data only:
name, bib, category, colour, team, flag, position, gap, laps, status, last and fastest lap. Photo and achievements are
optional inputs that stay empty until a data source exists. Who gets featured is decision D5.

---

## 5. Phases

Each ends with typecheck, lint, unit tests, the TV and guest Playwright specs, and screenshots at 1024×768,
1280×800, 1920×1080.

| # | Content | Done when |
|---|---|---|
| 0 | Frozen-clock Classic screenshot baseline | repeatable pixel comparison exists |
| 1 | `model/` extraction, settings, layout registry, `?layout=`, settings panel | Classic identical to baseline; Modern placeholder selectable |
| 2 | Modern tokens, fonts, logo, shell (header, stage, sidebar, ticker, QR, sponsors) | no overlap or overflow at all sizes |
| 3 | Modern Live by category and overall | 1, 3, 6, 9 categories; no truncated names at the floors |
| 4 | Page-aware rundown and rotation | every page airs; sidebar matches the screen |
| 5 | Modern Race, Results, Before, Up next, Wave results, idle and stale states | every phase has a Modern screen |
| 6 | Modern bumper and ad placement positions, durations | break sequence tests pass |
| 7 | Rider Spotlight (off), outdoor theme | previewable; no effect when off |

Until phase 5 is done, Modern should not be released: a phase without a Modern screen would look half-finished.

### Safeguards
- No change to judge screens, the mobile spectator page, API or database. In `SharePage.tsx` only the TV branch changes.
- No ranking or result logic in `layouts/` (extend the existing import-boundary test).
- No demo data in source (tests only).
- `Tv-New_design/` stays out of git (large files, sample names and brands).
- No commit, push or deploy until you ask.

---

## 6. Decisions for you

| # | Question | Recommendation |
|---|---|---|
| D1 | Classic has two faults: AUTO shows only part of the final results, and Results cuts names. Fix in Classic too? | Yes, as a separate small change before this work; otherwise Classic stays as it is |
| D2 | Which logo is final, and can you supply SVG / transparent files? | New Stitch podium for Modern |
| D3 | Themes: ship Premium Sports, Night, High contrast first, Outdoor last? Drop "Modern Cycling" until it has colours? | Yes to both |
| D4 | Show team names in rider rows? | Yes on Full HD; on tablets only with 1 category |
| D5 | Spotlight: who is featured and how often? | Category leaders in turn; decide before enabling |
| D6 | Hebrew: names only, or a mirrored right-to-left broadcast? | Names only now; layout written so mirroring can be added |
| D7 | Lap deficit wording: design "-1 LAP", Classic "+1 lap" | "-1 LAP" in Modern, matching removal labels |
| D8 | Design missing screens in Stitch first, or let me derive them? | Ask Stitch for Results, Race, Up next; phases 0–4 need not wait |

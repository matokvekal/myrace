# Commissaire Race TV — design handoff

For: Google Stitch (professional redesign).
Describes: the **current** implementation, version `1.2.1-rc.20` (commit `6490fce`), captured 2026-12-03.
Nothing here is a new design. No code was changed to produce it.

All screenshots use **synthetic data** (fictional race, fictional riders, mocked public API) on a local development server,
Chromium, locale `en-GB`, time zone Asia/Jerusalem. Browser chrome is not included: a real tablet that is not in full
screen has less height. The QR codes point at the local test address and are not usable.

---

## 0. Using this with Stitch

### 0.1 Attach these first

Stitch works best with a few representative images. Suggested set, all in `screenshots/`:

| Image | Why |
|---|---|
| `tv-1920x1080/live-6cat.png` | Main screen; QR covering rows |
| `tv-1920x1080/live-overall-3cat.png` | Full leaderboard row design |
| `tv-1920x1080/race-6cat.png` | Schedule / timeline |
| `tv-1920x1080/results-6cat.png` | Podium + table; truncated names |
| `tv-1920x1080/auto-2-coming-up-next.png` | Between waves |
| `tablet-1280x800/live-6cat.png` | Tablet layout |
| `tablet-1024x768/results-6cat.png` | Worst tablet case |
| `tv-1920x1080/ads-demo-live-6cat.png` | Sponsor positions |

### 0.2 Suggested brief (edit as you like)

> Redesign "Commissaire Race TV", an unattended broadcast screen for amateur and national cycling races (MTB, gravel).
> It runs on a Full HD television or a landscape tablet at the venue, seen from 3–10 m, by riders, families and
> spectators. Screens: Race overview (schedule), Live standings by category, Live overall leaderboard, Results with
> podium, Before race, Coming up next, Wave results, commercial break and brand bumper.
> Requirements: 16:9 first, 4:3 and 16:10 tablets as real layouts (not shrunk TV); no scrolling or interaction;
> full rider names readable; 1 to 9+ categories; Hebrew and English (RTL names inside an LTR layout); category colour
> as identity; clear difference between provisional, approved and official; reserved areas for QR code, ticker and
> sponsors so they never cover data; dark theme with replaceable colour variables.
> Use only the data fields listed in the attached description. Attached screenshots show the current design and its problems.

### 0.3 Constraints a redesign must respect

- **Data:** only the fields in [section 14](#14-available-race-data). No check-in data, no live GPS, no photos of riders,
  no split times between lines. Rankings come from existing rules; the design never computes them.
- **Honesty of labels:** LIVE standings are always provisional. "Approved" (one category, by judges) and "Official"
  (whole race) are different states. A podium appears only for an approved category. Stale data must be visibly stale.
- **Unattended:** no scroll, hover or click needed. Controls hide themselves.
- **Never blank:** every race phase and every data failure has something on screen.
- **Resolution:** 1080p and 4K are the same layout (all sizes are relative).
- **Optional elements:** ticker and sponsors are often absent. The layout must not leave holes without them.
- **Motion:** must have a static equivalent (`prefers-reduced-motion`). TV browsers are weak; prefer transform and opacity.

---

## 1. Screens and how they are reached

URL: `/share/<token>?view=tv`. Public, read-only, no sign-in.

| Parameter | Effect |
|---|---|
| no `tab` | **AUTO**: scenes rotate by themselves |
| `tab=race` / `tab=live` / `tab=results` | Pins one screen |
| `theme=default` / `night` / `contrast` | Colour theme |
| `tvspeed=1..30` | Speeds up AUTO timings (preview only) |
| `ads=demo` | Sample advertising, development builds only |

- A bare share link opens TV mode by itself on screens **1367 px wide or more**. On tablets the viewer taps the TV
  button in the spectator page header.
- Controls (bottom right: Auto · Race · Results · Live · Overall/By category · Full screen · Exit) appear on pointer or
  key use and hide after 3 s. The cursor hides too. Escape leaves TV mode when not in full screen.
- The screen is kept awake where the browser supports it.

![controls](screenshots/tv-1920x1080/controls-visible-live-3cat.png)

### Common frame

Four rows: **header → gold rule → main → footer**. Overlays drawn on top: QR badge, side sponsor, ticker, stale banner,
controls, commercial break.

### Race phases

| Phase | Meaning |
|---|---|
| before | No wave has started |
| running | At least one category is running |
| between | A wave has run, none is running, race not finished |
| finished | The judge pressed Finish Race |

A **wave** is the set of categories with the same wave number. Each category has its own colour, laps and start time.

---

## 2. RACE (overview)

![race](screenshots/tv-1920x1080/race-6cat.png)

- **Left, hero card:** up to **two** running waves (state, wave name, actual start time, category names, counts: on
  course / finished / DNF·DSQ·DNS). With nothing running: next start and its time, or "Finished".
- **Right, timeline:** time column (started or scheduled) · rail with a node (green ✓ finished, red pulsing running,
  gold next, hollow not started) · wave card (name, status chip, rider count, categories in a 3-column grid with colour
  bar and start time).
- Header context: date · location · "Wave N running". Clock: race time of the running wave, else next start.
- Footer: "Race overview" / "Race finished".
- Long schedules: TV pages every 10 s without splitting a wave. Tablet shows one list that **auto-scrolls** slowly
  (24 px/s, 3 s pause at each end; under reduced motion it steps every 8 s).

| 1 category | 3 | 6 | 9 |
|---|---|---|---|
| [TV](screenshots/tv-1920x1080/race-1cat.png) | [TV](screenshots/tv-1920x1080/race-3cat.png) | [TV](screenshots/tv-1920x1080/race-6cat.png) | [TV](screenshots/tv-1920x1080/race-9cat.png) |
| [1280×800](screenshots/tablet-1280x800/race-1cat.png) | [1280×800](screenshots/tablet-1280x800/race-3cat.png) | [1280×800](screenshots/tablet-1280x800/race-6cat.png) | [1280×800](screenshots/tablet-1280x800/race-9cat.png) |
| [1024×768](screenshots/tablet-1024x768/race-1cat.png) | [1024×768](screenshots/tablet-1024x768/race-3cat.png) | [1024×768](screenshots/tablet-1024x768/race-6cat.png) | [1024×768](screenshots/tablet-1024x768/race-9cat.png) |

*Data used:* 1 category = one running wave. 3 / 6 / 9 = three waves (finished, running, next) of 1 / 2 / 3 categories.

---

## 3. LIVE

Two layouts. **By category is the default.** Overall is only reachable with the on-screen button; AUTO never shows it.

### 3.1 By category

![live by category](screenshots/tv-1920x1080/live-6cat.png)

One panel per category of the running wave(s): colour top border, name, riders · laps, rows, "+N more · M riders".

- Row (TV): position · bib (white plate) · **LAST** First · laps `done/total` · gap (`Leader`, `+m:ss`, `+N lap`).
- Row (tablet, ≤1366 px wide): position · bib · name only. **Laps and gap are not shown on tablets.**
- Positions 1–3: gold / silver / bronze number; leader row has a gold left edge. A finished rider's gap turns green.
- Only riders who have crossed the line are listed. A category with none says "On course · waiting for the first crossing".
- Header: "Wave N · by category · top 10|5", LIVE + PROVISIONAL chips, race clock.

### 3.2 Overall (one wave at a time)

![live overall](screenshots/tv-1920x1080/live-overall-3cat.png)

Columns: Pos · Bib · Rider · Category (colour bar) · Laps (with progress bar) · Time · Gap · Status.
Order: racing riders, then waiting (dimmed), then DNF / DSQ / DNS (more dimmed). Leaders (top 3) stay **pinned** above
a dashed divider while the rest pages every 10 s. Rank changes glide, with ▲▼ N, a flash and a ring for 1.6 s.

### 3.3 No running wave

![no active wave](screenshots/tv-1920x1080/live-no-active-wave.png)

| 1 category | 3 | 6 | 9 (two pages) |
|---|---|---|---|
| [TV](screenshots/tv-1920x1080/live-1cat.png) | [TV](screenshots/tv-1920x1080/live-3cat.png) | [TV](screenshots/tv-1920x1080/live-6cat.png) | [p1](screenshots/tv-1920x1080/live-9cat.png) · [p2](screenshots/tv-1920x1080/live-9cat-page2.png) |
| [1280×800](screenshots/tablet-1280x800/live-1cat.png) | [1280×800](screenshots/tablet-1280x800/live-3cat.png) | [1280×800](screenshots/tablet-1280x800/live-6cat.png) | [p1](screenshots/tablet-1280x800/live-9cat.png) · [p2](screenshots/tablet-1280x800/live-9cat-page2.png) |
| [1024×768](screenshots/tablet-1024x768/live-1cat.png) | [1024×768](screenshots/tablet-1024x768/live-3cat.png) | [1024×768](screenshots/tablet-1024x768/live-6cat.png) | [p1](screenshots/tablet-1024x768/live-9cat.png) · [p2](screenshots/tablet-1024x768/live-9cat-page2.png) |

*Data used:* all N categories running in one wave (9–38 riders each), 38 minutes after the start.

---

## 4. RESULTS

![results](screenshots/tv-1920x1080/results-6cat.png)

Three columns: **result kind + podium + sponsor** | **table** | **category list** (current one highlighted, ✓ = approved).

- Table: Pos · Bib · Rider · Laps · Time · Status (FINISHED, DNF, DSQ, DNS, or a removal label such as `80% / -2 LAPS`).
  Only finishers are listed.
- Podium order 2 · 1 · 3: first name, last name, bib, time, step block. Not approved → a box saying the podium appears
  after approval.
- Result kind badge: "Official results" (gold) · "✓ Approved by the judges" (green) · "Provisional · awaiting approval" (amber).
- Before Finish Race only approved categories are listed; with none, "Race in progress".
- One category at a time, paged every **6 s**. Footer: category, `i/n`, "category k of m", dots, page count.

![official](screenshots/tv-1920x1080/results-6cat-official.png)

| 1 category | 3 | 6 | 9 |
|---|---|---|---|
| [p1](screenshots/tv-1920x1080/results-1cat.png) · [p2](screenshots/tv-1920x1080/results-1cat-page2.png) | [TV](screenshots/tv-1920x1080/results-3cat.png) | [TV](screenshots/tv-1920x1080/results-6cat.png) | [TV](screenshots/tv-1920x1080/results-9cat.png) |
| [p1](screenshots/tablet-1280x800/results-1cat.png) · [p2](screenshots/tablet-1280x800/results-1cat-page2.png) | [1280×800](screenshots/tablet-1280x800/results-3cat.png) | [1280×800](screenshots/tablet-1280x800/results-6cat.png) | [1280×800](screenshots/tablet-1280x800/results-9cat.png) |
| [p1](screenshots/tablet-1024x768/results-1cat.png) · [p2](screenshots/tablet-1024x768/results-1cat-page2.png) | [1024×768](screenshots/tablet-1024x768/results-3cat.png) | [1024×768](screenshots/tablet-1024x768/results-6cat.png) | [1024×768](screenshots/tablet-1024x768/results-9cat.png) |

*Data used:* race finished, every category but the last approved (the single category is approved), race not yet
approved. `results-6cat-official` has the race approved.

---

## 5. AUTO (automatic scene rotation)

The default when the link names no tab.

| Scene | Shows when | Airs for | Screenshot |
|---|---|---|---|
| Before race | phase before | 15 s | [TV](screenshots/tv-1920x1080/auto-1-before-race.png) · [tablet](screenshots/tablet-1280x800/auto-1-before-race.png) |
| Coming up next | a next wave exists, not finished | 12 s | [TV](screenshots/tv-1920x1080/auto-2-coming-up-next.png) · [tablet](screenshots/tablet-1280x800/auto-2-coming-up-next.png) |
| Live standings (by category) | a wave is running | 25 s | [TV](screenshots/tv-1920x1080/auto-3-live-standings-ticker.png) · [tablet](screenshots/tablet-1280x800/auto-3-live-standings-ticker.png) |
| Wave results | last finished wave has an approved category | 15 s | [TV](screenshots/tv-1920x1080/auto-4-wave-results.png) · [tablet](screenshots/tablet-1280x800/auto-4-wave-results.png) |
| Race overview | always | 12 s | [TV](screenshots/tv-1920x1080/auto-5-race-overview.png) · [tablet](screenshots/tablet-1280x800/auto-5-race-overview.png) |
| Final results | phase finished | 25 s | [TV](screenshots/tv-1920x1080/auto-6-final-results-official.png) · [tablet](screenshots/tablet-1280x800/auto-6-final-results-official.png) |
| Fallback card | everything else failed | 10 s | — |

| Phase | Order |
|---|---|
| before | Before race → Coming up next → Race overview |
| running | Live → Coming up next → Live → Wave results → Live → Race overview |
| between | Wave results → Coming up next → Race overview |
| finished | Final results → Race overview |

- Ineligible scenes are skipped. A scene that crashes is skipped and retried after 60 s.
- An empty or failed refresh keeps the last good data on screen, marked stale.
- **Coming up next** states: "Starting soon" with countdown (≤15 min), "Scheduled · starts in …", "Ready to start ·
  awaiting the start", "Start time to be announced". It also shows "Wave N completed" when relevant.

### Data refresh (TV)

10 s while a wave runs, 30 s otherwise. After live updates close, a light change check every 30 s. No page reload.

---

## 6. Header, footer, branding and logo

### Header (left to right)

1. **Brand block:** isometric cube logo (4.4 em tall) over "COMMISSAIRE" in small, widely spaced gold capitals.
2. **Race logo:** only if the race has an image URL (not present in the captures).
3. **Title block:** race name (uppercase, one line, ellipsis) · context line in gold or category chips (one line, extra
   chips are cut) · status chips.
4. **Sponsor** (`TV_HEADER`, optional).
5. **Clock block:** "Race time" or "Next start", very large, gold left bar. Hidden when there is no real time to show.

Chips: `LIVE` (red, pulsing dot) · `FINISHED` (gold) · `DATA DELAYED` / `UPDATES ENDED` (amber) · `PROVISIONAL` (amber
outline) · `OFFICIAL RESULTS` (gold outline). "Not running" shows no chip.

### Footer

Left: note in spaced capitals · centre: page label, dots (max 12), "Page x / y" · right: "Updated HH:MM:SS" or the
delayed / ended message. A thin gold line on the top edge fills as the page timer.

### Logo files

| File | Used by |
|---|---|
| `public/logo-backup/logo.png` (cube: rider number, time, status faces) | TV header and bumpers |
| `public/logo.png` (1-2-3 podium on black) | The rest of the app (installed-app icon family) |

**Open question:** the TV and the app use two different marks. Decide which one the redesign uses before sending it to Stitch.

### Typography and colour

Font stack `"Assistant", "Roboto", Arial, sans-serif`. No web-font loading was found, so the face depends on the device.
Tabular figures everywhere. Weights are heavy (750–900) for names, numbers and titles.

---

## 7. Themes

| Token | Default ("Classic blue") | Use |
|---|---|---|
| `--tv-bg-1` / `-2` / `-3` | `#183a6b` / `#0b1b35` / `#050d1c` | Background gradient |
| `--tv-ink` / `-2` / `-3` | white at 100 / 78 / 52 % | Text levels |
| `--tv-accent` | `#f2c14e` | Gold accent |
| `--tv-live` | `#ff4d55` | Running / live |
| `--tv-green` | `#3ddc84` | Finished / approved |
| `--tv-amber` | `#ffb347` | Provisional / stale |
| `--tv-line`, `--tv-row`, `--tv-row-alt` | white at 12 / 6.5 / 3.5 % | Borders and rows |
| gold / silver / bronze | `#f7dc8a→#c9982f` / `#eef1f5→#9aa4b1` / `#f0b88a→#a9622c` | Podium |

A theme only overrides colour variables. **Night:** bg `#26214f / #0f0d24 / #05040e`, accent `#8fd3ff`.
**High contrast:** pure black, brighter secondary text, accent `#ffe14d`. There is no light theme; TV ignores the app theme.

| Night | High contrast |
|---|---|
| ![night](screenshots/tv-1920x1080/theme-night-live-6cat.png) | ![contrast](screenshots/tv-1920x1080/theme-contrast-live-6cat.png) |

---

## 8. Category colours and rider information

### Category colour

- Assigned automatically from a 47-colour palette so that categories that can be on course together look different
  (or picked by hand by the organizer). May be empty → grey `#5d6b82`.
- On TV: thin bar beside the name (header, timeline, overall row, next wave) and the panel's top border.
  **Not used** in the results table, podium, category list or wave-results cards.
- Nine palette colours are below 3:1 contrast on the navy background: Indigo `#4B0082` (1.3), Maroon `#800000` (1.6),
  Dark Red `#8B0000` (1.7), Dark Slate Blue `#483D8B` (1.9), Dark Magenta (2.0), Rebecca Purple (2.0), Saddle Brown (2.4),
  Firebrick (2.6), Blue Violet (2.9). As a thin bar they nearly disappear.

### Rider information per view

| Field | Live by category | Live overall | Results | Podium | Wave results |
|---|---|---|---|---|---|
| Position | yes | yes | yes | step number | yes |
| Bib | yes | yes | yes | yes | yes |
| Name order | **LAST** First | First **Last** | First Last | First / Last stacked | First Last |
| Category | panel | column | header | header | card title |
| Laps | TV only | yes + bar | yes | — | — |
| Time | — | yes | yes | yes | — |
| Gap | TV only | yes | — | — | — |
| Status | — | yes | yes | — | — |
| Team, flag | — | — | — | — | — |

Hebrew names take their own text direction, so in a left-to-right row they jump to the right edge of the name column,
far from the bib. Visible in most screenshots.

---

## 9. Responsive layout and pagination

### Scaling

One base font: `min(1.852vh, 1.0417vw)`; everything else is relative to it.

| Screen | Base font | Smallest text |
|---|---|---|
| 1920×1080 | 20 px | 13.6 px |
| 1366×1024 | 14.2 px | 9.7 px |
| 1280×800 | 13.3 px | 9.1 px |
| 1024×768 | 10.7 px | 7.3 px |
| 800×1280 (portrait) | 8.3 px | 5.7 px |

The formula assumes 16:9. On 4:3 and 16:10 the width decides, so text shrinks and height is left unused.

### "Tablet" rules (viewport ≤ 1366 px wide, so a 720p TV counts too)

- Live by category: name-only rows, compact panel titles.
- Race: smaller hero, 2-column categories, auto-scrolling list instead of pages.
- Portrait: at most 3 panels, stacked.
- Results and Live overall have **no** tablet variant.

### Live panel grid

| Categories | Grid | Riders per panel | Pages |
|---|---|---|---|
| 1 | 1×1 | up to 10 | 1 |
| 2 | 2×1 | up to 10 | 1 |
| 3 | 3×1 | up to 10 | 1 |
| 4 | 2×2 | up to 10 | 1 |
| 5–6 | 3×2 | up to 5 | 1 |
| 7+ | 3×2 | up to 5 | balanced, max 6 per page (7 → 4+3, 9 → 5+4) |
| portrait tablet | 1×3 | up to 10 | max 3 per page |

Rows are also limited by measured height (never fewer than 3). Live pages only the **categories**; riders below the cut
are never shown.

### Other paging

| View | Rule | Interval |
|---|---|---|
| Live overall | measured rows; top 3 pinned when ≥ 8 rows fit; waves never mixed | 10 s |
| Results | one category at a time, split by measured rows | 6 s |
| Race (TV) | whole waves per page | 10 s |
| Race (tablet) | auto-scroll | continuous |

---

## 10. Current layout problems

Measured and seen in the captures. Problems are listed most severe first.

### 10.1 On both TV and tablet

1. **Rider names are cut to about three letters in Results** ("Noa…", "Luc…") at every size, including Full HD. Every
   row on a full page is truncated; the surname is never visible. The podium column (32 em) and category list (15 em)
   leave the name column almost no width, while the podium column is largely empty.
   ![truncated](screenshots/tablet-1024x768/results-6cat.png)
2. **AUTO never shows most final results.** Final results airs for 25 s, pages turn every 6 s, and the scene restarts
   at page 1 each time. Observed for 90 s with 6 categories and 13 pages: only pages 1–5 aired (Men Elite, Women Elite);
   four categories never appeared. A pinned `tab=results` link pages through everything.
3. **The QR badge covers data** (section 11).
4. **Sponsor side slot covers rows**; the ticker covers the bottom of the panels (sections 12 and 13).
5. **Large empty areas:** Race screen lower half; Live panels keep blank space below row 5 while saying "+25 more";
   Before race and Wave results use only the top part.
6. **Wave results looks unfinished:** doubled numbering ("1. 1. 101"), plain unstyled list, Hebrew entries thrown to the
   far right, no category colour, and the header still says "LIVE".
7. **Mixed approval messages:** a header chip says "Provisional", the panel says "Approved by the judges" and the footer
   says "awaiting approval" at the same time (category approved, race not yet).
8. Date is shown raw (`2026-12-03`). Long names are cut in 3×2 panels on TV ("ROSENBERG-FELD…").
9. In Before race the race name appears twice (header and card) and the time twice (card and clock).
10. With 9 categories the first page has an empty sixth cell.

### 10.2 Tablet specifically

1. Text is very small: 7–9 px for column heads, meta and footer on 1024×768 and 1280×800 (see 9).
2. 4:3 and 16:10 are a shrunk 16:9 layout; the extra height stays empty.
3. Live drops laps and gap, even where there is room.
4. Race: the hero card shrinks to a narrow column; counts wrap onto two lines.
5. On devices with a 12-hour locale the start times wrap and are **clipped** at the left ("04:13 PM"):
   ![12h](screenshots/tablet-1280x800/race-6cat-us-12h-locale.png)
6. Results footer note wraps to two lines under the QR badge.
7. Portrait is barely usable (8 px base).
   [live](screenshots/tablet-portrait-800x1280/live-6cat.png) ·
   [race](screenshots/tablet-portrait-800x1280/race-6cat.png) ·
   [results](screenshots/tablet-portrait-800x1280/results-6cat.png)
8. Tablets do not enter TV mode by themselves.

iPad Pro size: [live](screenshots/tablet-1366x1024/live-6cat.png) · [race](screenshots/tablet-1366x1024/race-6cat.png) ·
[results](screenshots/tablet-1366x1024/results-6cat.png)

---

## 11. QR code

- Fixed badge, **bottom left, on every TV view**: white QR (7 em) + "Scan to follow / on your phone", dark backing.
- Encodes the plain public race link (opens the phone spectator page).
- It floats above the layout with **no reserved space**. It covers: the footer note on every screen; the last rows of
  the bottom-left Live panel with 4+ categories; the last rows of the overall leaderboard; the start of the ticker.

---

## 12. News ticker

- **AUTO mode only.** One line scrolling right to left above the footer, about 90 px/s. Nothing is drawn when empty.
- Content is built only from public facts, in this order: race finished (official / provisional) · waves on course with
  rider count · completed waves · next start · approved categories · event name, place, date · fixed configured
  messages (none by default) · sponsor lines.
- It overlays the bottom of the main area (no reserved row). Each loop starts off screen, so it is often nearly empty.

![ticker](screenshots/tv-1920x1080/auto-4-wave-results.png)

---

## 13. Advertising, bumpers and transitions

**Advertising is off by default** and production has no configured campaigns: no element, no space. There is no admin
screen yet. See `docs/advertising.md`. The captures use the development demo.

### 13.1 TV placements

| Placement | Position | Max size | Kinds |
|---|---|---|---|
| `TV_HEADER` | header, before the clock | 9 × 4.2 em | logo, image, animation |
| `TV_SIDE` | bottom right, every view (overlay) | 14 × 5 em | logo, image, animation, text |
| `TV_TICKER` | ticker, after race facts | one line | text |
| `TV_RESULTS_SPONSOR` | Results, under the podium | 16 × 5 em | logo, image, text |
| `TV_FULLSCREEN` | commercial break, AUTO only | full screen | image, video, animation, logo, text |

Several creatives in a slot rotate (8 s default). Video is always muted. Campaigns can be global, per federation, race
or category. In the demo captures, captions truncate ("De…") and the side slot hides rider rows.

![ads live](screenshots/tv-1920x1080/ads-demo-live-6cat.png)
![ads results](screenshots/tv-1920x1080/ads-demo-results-6cat.png)

### 13.2 Commercial break (interlude)

Broadcast → pre-ad bumper → advertisement → post-ad bumper → broadcast.

- Defaults: every 120 s, ad 10 s, bumpers 1.5 s each, hard cap 20 s, media preloaded first (4 s limit).
- Allowed only **before, between and after** racing. A wave starting or changing ends the break at once.
- The race keeps updating underneath. "ADVERTISEMENT" label at top right.

| Pre-ad | Advertisement | Post-ad |
|---|---|---|
| ![pre](screenshots/tv-1920x1080/break-1-pre-ad-bumper.png) | ![ad](screenshots/tv-1920x1080/break-2-advertisement.png) | ![post](screenshots/tv-1920x1080/break-3-post-ad-bumper.png) |

### 13.3 Brand bumpers

| Bumper | Text | Length | State |
|---|---|---|---|
| Pre-ad | "We'll be right back" | 1.5 s | on |
| Post-ad | "Back to the race" | 1.5 s | on |
| Scene sting | "Commissaire TV" | 0.9 s | built, **off** |
| Opening / closing | — | — | role reserved, none made |

Composition: cube logo (9 em) + "COMMISSAIRE TV" + line, on a radial navy background. Motion: whole group fades in and
out; logo scales 0.6 → 1.06 → 1 with a −12° rotation settling. Video bumpers are supported; others can be plugged in.

### 13.4 Transitions and motion

| What | Motion |
|---|---|
| Scene change | veil in the page colour fades out, 600 ms (not a true crossfade) |
| New page | fade up 0.4 em, 0.5 s |
| Rank change | rows glide; ▲▼, flash and ring, 1.6 s |
| LIVE dot, running node | pulse, 1.6 s |
| Page timer | gold line fills over 10 s |
| Category list highlight | colour fade 0.4 s |
| Creative presets | fade, pulse, slide, zoom |

Reduced motion switches off or hides all of the above except essential state.

---

## 14. Available race data

Everything the public screen receives. Rows marked **unused** are available to a new design with no server work.

### Race

| Field | On TV now |
|---|---|
| name, date, location | yes |
| image (race logo URL) | yes, when set |
| status | yes |
| time, type, raceType (MTB / Gravel), level | unused |
| orgenizer, owner, site, takanon (rules link) | unused |
| distance | unused |
| waveColors | unused |
| map centre, zoom, track points, markers, tracks | unused (course map possible) |

Not available to the public screen: join code, phone, owner id.

### Category

| Field | On TV now |
|---|---|
| name (plus legacy sub-category), colour, wave number | yes |
| laps, scheduled start, actual start, finish, status | yes |
| 80 % rule / lapped rule enabled | unused |
| default bib background and text colour | unused |

Ignored categories are never sent.

### Rider

| Field | On TV now |
|---|---|
| bib number; first, middle, last name | yes |
| category, status (standing, running, finished, DNF, DSQ, DNS) | yes |
| lap count, per-lap details (start, end, lap time) | count yes; lap times **unused** (last lap, fastest lap possible) |
| arrival time, elapsed time from start | yes (gap, time) |
| category position | yes |
| removal rule (80 % / lapped), laps at removal | yes, as a label |
| team | **unused** |
| flag (artwork exists only for GB, IL, IT, US) | **unused** |
| race position, start position, last lap time, distance | unused (may be empty) |

Not sent to the public screen: rider photo, comment, chip number, points, UCI id, federation, seeding.

### Other

Per-category approvals and the race-wide approval (time only, no judge name); server clock offset; data freshness.

---

## 15. Not captured

Race logo in the header · UCI removal labels · two or more simultaneous running waves · invalid-link error page and the
loading screen (neither uses the TV design) · fallback card · video creatives · 4K (same layout as 1080p by design) ·
real tablet hardware and TV browsers.

---

## 16. Source map

| Area | Path (under `src/app/share/`) |
|---|---|
| TV shell, controls, QR placement | `broadcast/BroadcastView.tsx`, `ShareQr.tsx`, `shareQr.module.css` |
| Header, footer | `broadcast/BroadcastHeader.tsx`, `broadcast/BroadcastPagination.tsx` |
| Race / Live / Results | `broadcast/BroadcastRace.tsx`, `BroadcastLiveByCategory.tsx`, `BroadcastLeaderboard.tsx`, `BroadcastResults.tsx` |
| Paging, tablet detection, auto-scroll | `broadcast/paging.ts`, `broadcast/useBroadcast.ts` |
| AUTO | `broadcast/core/`, `broadcast/scenes/Scenes.tsx` |
| Styles, themes | `broadcast/broadcast.module.css`, `broadcast/core/themes.ts` |
| Advertising, bumpers | `advertising/`, `branding/` |
| Data | `usePublicRaceFeed.ts`, `src/shared/race/state.ts`, `src/shared/race/access.ts` (`projectPublicState`) |

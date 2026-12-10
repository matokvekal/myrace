# Modern Race TV: approved visual design

Approved 2026-12-04. **This is the reference for how Modern TV looks.** Keep its colours, typography, contrast and
visual hierarchy. A visual change needs the owner's approval, with before and after screenshots.

## Reference screenshots (`approved-design/`)

Open `approved-design/index.html` to compare them. All use a simulated race and demo partners.

| Approved appearance | File |
|---|---|
| Live, dark, 1920×1080 | `live-3-now.png` |
| Live, Outdoor, 1920×1080 | `outdoor-now.png` |
| Live, tablet 1024×768, dark / Outdoor | `tablet-now.png`, `tablet-outdoor-now.png` |
| Results, dark / Outdoor | `results-now.png`, `results-outdoor-now.png` |
| Position change, Outdoor | `move-outdoor-now.png` |

History only, not to be copied: `live-1-original.png`, `live-2-previous.png`, `outdoor-previous.png`,
`tablet-original.png`. `stitch.png` is the original Stitch screen the design started from.

Not pictured (they use the same tokens): schedule, before race, up next, spotlight, commercial break, Night and
High contrast themes.

## Colour tokens

Dark is the default and "Premium Sports" (`broadcast/modern/modern.module.css` `.root`). Outdoor High Contrast is
`MODERN_OUTDOOR` in `broadcast/core/themes.ts`.

| Token | Use | Dark | Outdoor |
|---|---|---|---|
| `--tv-s0` | canvas | `#000000` | `#ffffff` |
| `--tv-s1` | panels, header, sidebar | `#0a0f13` | `#ffffff` |
| `--tv-s2` | panel heading, ticker | `#0f1418` | `#ffffff` |
| `--tv-s3` | podium rows, active step | `#1b2024` | `#ffffff` |
| `--tv-ink`, `--tv-strong` | text and rider data | `#ffffff` | `#000000` |
| `--tv-ink-3` | quietest text | `#dfe3e9` | `#101417` |
| `--tv-line` | row hairlines | `#4a555f` | `#6e7881` |
| `--tv-edge` | frames (2 px) | `#6e7881` | `#101417` |
| `--tv-primary` | active rundown step | `#5cc4ff` | `#003f66` |
| `--tv-accent`, `--tv-amber` | context line, laps down | `#ffd000` | `#523600` |
| `--tv-gold` / `silver` / `bronze` | places 1–3 | `#ffd000` / `#d5dde5` / `#ff9d3c` | `#ffd000` / `#b6c0ca` / `#ff9d3c` |
| `--tv-live` | LIVE badge | `#e00034` | `#c4002d` |
| `--tv-green` | finished, approved | `#00e676` | `#00511f` |
| `--tv-bib-bg` / `--tv-bib-ink` | BIB plate | `#ffffff` / `#000000` | `#000000` / `#ffffff` |
| `--tv-up-bg` / `--tv-down-bg` | row that gained / lost | `#005a26` / `#7d0012` | `#a6ffcb` / `#ffc4c9` |

Signal blocks, the same in both: `--sig-yellow` `#ffd000`, `--sig-green` `#00e676`, `--sig-red` `#c4001d`.

## Typography

Space Grotesk (headings, badges), Geist (names), Geist Mono (positions, BIBs, times, gaps), Heebo for Hebrew. Self-hosted.
Surname or full name, position, BIB, time and gap are weight 800; given name and category 700; team 600.

## Hierarchy and treatments

- **Category:** its own race colour, unmixed, as a thick band along the top and side of the panel heading. The name
  stays on a solid surface.
- **Places 1–3:** filled gold, silver and bronze position blocks with a matching stripe; tinted rows in dark.
- **Leader:** solid yellow "LEADER" block ("LDR" in narrow panels).
- **BIB:** a plate on every row.
- **Battle, rider badges:** solid yellow blocks. **Position change:** green or red arrow block and row fill.
- **LIVE** solid red, **Provisional** solid amber. Ticker tags are solid amber.
- Solid surfaces only. Nothing is dimmed, including stale data (it is labelled instead).

## Contrast

Measured on the live screen at 1920×1080 and 1024×768, both themes: all primary race text is at least 10:1.
Keep at least 7:1. The LIVE badge is a status mark at about 5–6:1.

## Logo

Modern TV uses **04 — Beveled Shields** from the Stitch logo board (`src/app/assets/tv/logo-shields.svg`, margins
cropped, shapes unchanged) in the header and the bumpers. The screenshots above predate it and show the earlier podium
mark; everything else in them stands. Logo pictures: `approved-design/logos.html`. 05 — Interlocking Cubes
(`logo-cubes.svg`) is kept as an alternative, viewable on a development build with `logo=cubes` in the link. Classic and
the app keep their own logos.

Layout, zones, animation and screen transitions are described in [MODERN.md](MODERN.md).

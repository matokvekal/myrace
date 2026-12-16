# VISION Phase 1: results (2026-12-16)

PC: i7-4770, GeForce GT 710, headless Chromium, WASM x4. **No real phone has been used yet.**

## Recognition

| Test | v6 tiny (6 MB) | v5 mobile English (13 MB) |
|---|---|---|
| Synthetic plates 3, 12, 122, 1021; 777 outside the zone | 4/4, outside ignored | 4/4, outside ignored |
| Frame time, those plates | 340-470 ms | 500-1200 ms |
| Race clip, every frame at 8 fps: precision / recall | 100% / 100% | 50% / 50% |
| Race clip, replayed in real time: recall per run | 100%, 50%, 50% | 50%, 0% |
| Speed in real time | 2-3.6 fps, median 230-480 ms | about 1.6 fps, median 520-640 ms |

- The clip is one 10 s AI-generated video with two riders (21, 12). Far too small to claim an accuracy.
- Real-time recall varies between runs: rider 12 is readable for a moment and 3 reads are needed. With
  `reads=2` recall stayed 50% in three runs, so speed is the limit.
- No wrong number was registered on the clip. The "unexpected 12" in some runs is rider 12 itself, seen in a later
  shot the manifest does not list.
- **WebGPU:** real Chrome on the GT 710 gave no answer for the first frame within 15 s. WASM is the default.
- **Tesseract.js** (already in the app) on the same 80 zone crops: `21` never, `12` once, and confident wrong
  numbers (4, 32, 47). PaddleOCR is kept.
- **Live-camera path** (Chromium fake camera, 12 / 122 / 1021): all three, one evidence picture each, landscape
  and a portrait-shaped page; wake lock held when permitted.

## Angled plates (synthetic only, an upper bound)

Stills, plates read of 4:

| Digit height (1080p) | 0-45 deg | 60 deg | 70 deg |
|---|---|---|---|
| v6 tiny 90 / 40 / 24 px | 4 / 4 / 4 | 4 / 3 / 3 | 1 (+1 wrong) / 0 / 0 |
| v5 mobile 90 / 40 / 24 px | 4 / 4 / 4 | 2 (+1 wrong) / 4 / 4 | 0 (+1 wrong) / 1 (+2 wrong) / 2 (+1 wrong) |

Moving clips at 45 deg (front-left, front-right, rear-left, rear-right; 2-, 3- and 4-digit bibs, two at a time):
100% precision and recall in all four with both model sets, stepped mode.

## Fixed during this work

A different rider appearing near where a confirmed plate had been, within 1.5 s, was absorbed into it and **lost
silently** (the second pair of the angle clips). Plates are now matched by number first, then by position only for
compatible numbers. Covered by unit tests.

## Known limitations

- Not tested on any phone: true speed, heat, battery, camera zoom, autofocus, motion blur, portrait frames.
- At about 2 fps a rider readable for under 1.5 s is missed (listed as "not confirmed" at best).
- No plate detector: any number inside the zone is read (jerseys, banners). The start list marks unknown bibs
  but does not suppress them.
- Without a start list, bib 12 right behind 122 at the same spot (within 1.5 s) is taken for a cut-off read.
- While a plate is not yet confirmed, a next bib one digit apart at the same spot can merge with it.
- No perspective correction; 60 deg is marginal, 70 deg fails.
- Times are "nearest the reference line" at the processing rate. Not finish timing.
- One real-time replay with v5 did not finish its automated run; not reproduced in 3 later runs.
- Not in the app, so there is no entitlement gate yet; anyone on the same network can open the harness while it runs.

## Regression

- Baseline = `d1112c5` (main), CI run 49717117683: server job and Playwright passed; unit tests **1282 passed,
  2 failed**, both known intermittent ones (TASK-018 `finishRacePending`, TASK-020 `rejectedActions`).
- After VISION: the plugin is outside the core's TypeScript, Vitest and Vite inputs, and nothing in `src/`,
  `server/`, `tests/` or `scripts/` imports it. `eslint plugins/vision` is clean. Plugin: type check clean,
  19 unit tests pass.
- The core suite was **not** rerun locally: the working tree holds another session's unfinished changes, so the
  result would not describe VISION.

## Changes outside the plugin

`docs/BACKLOG.md` and `docs/CURRENT_STATE.md` (task entry and progress). No code, configuration, dependency,
database or CI change. `video/` (the clip) is untracked and was already there.

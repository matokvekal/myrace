# Frame strategies: design and measurements (2026-12-16)

Capture and OCR are separate. Every frame keeps the time it was **taken**; a strategy decides which frame OCR
works on next, possibly seconds later. The same code (`pipeline/strategies.ts`) runs in the harness and in the
offline replay.

| Id | What it does | Queue / memory bound | Delayed reading |
|---|---|---|---|
| A latest | the original frame policy: a frame is used only if OCR is idle (at most 8 per second) | 1 frame | no |
| B burst | samples at 2 fps, keeps every frame while something moves; a full queue thins its most crowded moment | 24 frames | yes |
| C rolling | when a movement ends (or after 2.5 s) reads the 8 sharpest, evenly spread frames of it | 32 queued + up to 48 buffered | yes |
| D tracks | detector only, plates followed across frames, the best crops (size x sharpness) of each plate recognized; a named plate is re-checked every 0.6 s | 16 queued + 5 crops per plate, 24 departed plates | yes |
| E | not a frame policy: model choice and numeric-only decoding, combinable with A-D | | |

A frame is the scanning zone at full resolution (about 2 MB at 1080p landscape): 32 held frames are about 64 MB.

**Limits of what was built**
- D follows **number plates** (text boxes), not riders. There is no person or bicycle detector.
- E has **no dedicated number model**. "Numeric only" restricts the same PaddleOCR model to digits. No digit-only
  model from a trusted, licensed source was added, and no model was trained.
- C keeps selected frames, not a video: what it did not select cannot be read later.

## Measuring

`npm run evaluate` records the models' output once for every frame of eight synthetic scenarios
(`bench/scenarios.ts`: 1, 2, 4, 6, 10, 20 riders, overlapping plates, 45-62 degree plates; 55 passages), then
replays it for each strategy on a virtual clock. Same pixels and same OCR results for every strategy, repeatable.

- A passage counts only with the right number at the right time. Every extra report of a rider is a duplicate
  and counts against precision.
- "2x / 4x PC time" multiply the measured times of this PC (i7-4770, WASM): detector 160 ms, 15 ms per crop.
  They are **assumptions**, not phone measurements.

## Results after the review fixes (`reports/dataset/fixed.md`, 2026-12-17)

Same 8 synthetic scenarios, same recordings. "baseline" = Baseline A frozen in `baseline/` (identical to tag
`vision-baseline-a`); the other rows use the fixed tracker and strategies. v6 tiny, detector 1536, found of 55:

| speed | baseline = A latest | B burst | C rolling | D tracks |
|---|---|---|---|---|
| half PC time | 49 | 50 | 50 | 49 |
| PC | 47 | 50 | 50 | 50 |
| 2x PC time | **14** | 49 | 50 | 49 |
| 4x PC time | **0** | 49 | 50 | 45 |
| precision, PC | 96% | 96% | 96% | 96% |
| duplicates, PC | 0 | 0 | 0 | 0 (2 held back as repeats) |
| decision delay median / p95, PC | 0.8 / 1.5 s | 2.7 / 5.5 s | 3.8 / 6.5 s | 2.5 / 6.2 s |
| decision delay p95, 4x | - | 20.4 s | 20.2 s | 15.5 s |

- **Real-time reading is the fragile design.** A loses almost everything once the device is twice as slow as this
  PC. B, C and D keep their recall and pay in delay (and in a backlog that runs on after the video ends).
- **Overlapping plates fail in every strategy** (0 or 1 of 6): a worst case, plates covering each other all the time.
- The review fixes removed D's 2 duplicates (they are now held back as repeats) and raised C from 47 to 50.
- The numeric model (`digits-1536`, same file) found 49 at PC speed in every strategy and 20/20 in the 20-rider
  scene. Synthetic only: on real footage it was the weakest ([results/real-footage.md](results/real-footage.md)).
- Detector 960 and v5 mobile: see `reports/dataset/fixed.md` (all engines, all speeds, all options).
- A simulated shaking camera changed results by at most one passage.

### In a real browser (one run each, the 8-rider video, this PC)

| | A | B | C | D |
|---|---|---|---|---|
| found | 7/8 | 8/8 | 8/8 | 8/8 |
| reported twice | 0 | 0 | 0 | 3 |
| decision delay median | 0.9 s | 5.2 s | 3.1 s | 3.5 s |

## Known faults left in the strategies (from the review)

- With bib 12 and then 122 at the same spot, only 122 is registered; 12 is listed as "also read" for checking.
- On real footage the plate-in-bike-box rule mixes numbers in a bunch (see results/real-footage.md).
- (Fixed 2026-12-17: D's contained-number and follower cases, and D's duplicates.)

## Not measured yet

- Any phone: speed, heat, memory with 30+ held frames, WebGPU.
- Longer races. A bounded queue on a slow phone with continuous traffic will start thinning frames; these
  scenarios last under 15 s each.

## Strategy F: plate localisation and preprocessing (experimental, not a frame strategy)

Not a way of choosing frames but a replacement for "detect text once, read it": the detector runs on halves of the
band and optionally on tilted views, and the unchanged recogniser reads everything (`recognition/plateLocalizer.ts`,
harness switch "plates"). It combines with A, B and C. Measured against replacing the recogniser in
`results/RESEARCH-REPORT.md` section 10: better localisation helps reading more than a different model does, but the
simple version doubles the cost and did not produce more confirmed registrations on the real clips.

## Strategy G: front and rear camera workflows (camera role, not a frame strategy)

Works with any of A to F as the frame strategy; it defines what a *camera* does with them. Front: detect early, read while approaching, track to the line. Rear: detect riders at or near the line, keep the original crossing timestamp, keep tracking and reading after the line, join the number afterwards. Both: rolling buffer, crossing evidence plus best number picture, no dependence on another camera, no assumption that the approach is visible (a rider first seen at or just past the line gets an *estimated* crossing time with a wide uncertainty, `findLateCrossing`). A late number fills the crossing record and never changes its time (`tests/live.test.ts`). Role is selected per camera in the harness. Accuracy per role and combined is a field-trial report item (BETA-PLAN S8); no real front/rear data has been measured yet.

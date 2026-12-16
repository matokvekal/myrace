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

## Results: v6 tiny, detector 1536 (`reports/dataset/strategies-v6-1536.md`)

| speed | A latest | B burst | C rolling | D tracks |
|---|---|---|---|---|
| half PC time | 49/55 | 50/55 | 47/55 | 49/55 |
| PC | 47/55 | 50/55 | 47/55 | 50/55 |
| 2x PC time | **14/55** | 50/55 | 47/55 | 49/55 |
| 4x PC time | **0/55** | 50/55 | 47/55 | 45/55 |
| precision, PC | 96% | 96% | 98% | 93% |
| duplicates, PC | 0 | 0 | 0 | 2 |
| decision delay median / p95, PC | 0.8 / 1.5 s | 3.0 / 6.0 s | 2.8 / 3.2 s | 2.5 / 6.2 s |
| decision delay p95, 4x | - | 20.8 s | 15.3 s | 14.6 s |

- **Real-time reading is the fragile design.** A loses almost everything once the device is twice as slow as this
  PC, because a plate is not seen three times. B, C and D keep their recall and pay in delay.
- **Overlapping plates fail in every strategy** (0 or 1 of 6). In that scenario half the plates cover each other
  for their whole time on screen and are drawn without edges, so the detector sees one white shape: a worst case.
- The other seven scenarios at PC speed: B found 49 of 49, D 49 of 49 (two reported twice), C 47, A 47.
- **B is the best of the four on this data.** D matches its recall at PC speed but reports riders twice.
- Numeric-only changed little (+1 found for A); quick confirmation added up to 2 found with no more wrong
  numbers here. Neither is enough evidence to change the default.
- A simulated shaking, noisy camera changed results by at most one passage.

### In a real browser (one run each, the 8-rider video, this PC)

| | A | B | C | D |
|---|---|---|---|---|
| found | 7/8 | 8/8 | 8/8 | 8/8 |
| reported twice | 0 | 0 | 0 | 3 |
| decision delay median | 0.9 s | 5.2 s | 3.1 s | 3.5 s |

## Known faults left in the strategies (from the review)

- With bib 12 and then 122 at the same spot, only 122 is registered; 12 is listed as "also read" for checking.
- D: a rider whose number is contained in the previous one (12 after 122), in the same place, is not recognized.
- D: a follower who takes a named plate's place and leaves within about 1 s is lost without an entry.
- D: repeats. Its duplicates on this data are one rider followed as two plates.

## Not measured yet

- Detector 960 and the v5 model across strategies: the recording was stopped when the PC ran out of memory.
  Resume with `npm run evaluate -- --engines v6-1536,v6-960,v5-1536` (finished recordings are reused).
- Any phone: speed, heat, memory with 30+ held frames, WebGPU.
- Longer races. A bounded queue on a slow phone with continuous traffic will start thinning frames; these
  scenarios last under 15 s each.

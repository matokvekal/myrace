# Follow-up after checkpoint fe9efd8: QA, registration gap, context rules, perspective, plate-detector research

Analysis only. No model was trained, no evaluation plate was used for training, nothing was uploaded, Core untouched.
Riders are labelled by clip letter and order (A1, B2, …), never by number. Real numbers and per-rider tables with numbers are in
the git-ignored `reports/riders/`.

## 1. Independent QA of Strategy F (read-only reviewer)

Verified: the report numbers match the raw files; rotation inverse, tile offsets and normalisation are correct; the baseline and F use
the same frames, band, model, threshold and scorer in Test 1; no hand box or truth reaches a read; nothing trains on the 21 plates; no
real numbers, clip names or media are tracked; the localizer defaults to off; `tsc` clean, 2/2 tests.

Findings that change how Section 10 of the research report must be read (none changes a measured number):

| # | Finding | Effect on the claim |
| --- | --- | --- |
| 1 | **Selection bias:** 12 variants were scored on the same 13 frames / 21 plates, then the winner (two tiles) was used in the pipeline test. The 9 → 12 gain is **3 plates** (none lost); one-sided sign test p ≈ 0.125 | The gain is suggestive, not established |
| 2 | **Resolution confound:** tiles double the detector pixels on the wide band and double the compute. "Baseline at 2560/3072 detector side" was never run | "Localisation beats swapping the model" over-attributes the gain: it may be only more pixels |
| 3 | **Scoring:** a plate counts right if any confident read equals the truth even if another confident read on it is wrong, which flatters multi-view variants (F5–F9); their "wrong" is a lower bound | Same direction as the end-to-end result (more wrong numbers) |
| 4 | **Different recorder settings:** baseline pipeline recording used `maxBoxes 24`, F used 40 (Test 2 only) | Test 2 comparison not on identical settings |
| 5 | Box mapped back from a rotated view is the *bounding box of the rotated rectangle* (inflated, unclamped): duplicates survive the merge, strays rise with tilt (11 → 52) | Tilt variants overstate strays; may mis-assign a neighbour's number |
| 6 | Contrast is applied twice on rotated tiles (only the contrast variant F7) | Minor |
| 7 | `rescued` counts before merge; ms exclude rotation/tile/merge work | Costs slightly understated |
| 8 | No try/finally around bitmaps (leak on error path only); `mergeReads` has no cross-view voting | Design limits |
| 9 | `tests/localizer.test.ts` only tests the merge, not the coordinate mapping | Riskiest part untested |
| 10 | "Other strategies unchanged" holds through `baseline/` only; the working strategies and tracker changed in fe9efd8 | Wording |

Corrected verdict: *two-tile localisation read more plates on the best frame (12 vs 9 of 21) on this small sample, with the
selection and resolution caveats above; end to end it did not register more riders, produced more wrong registrations and cost about
twice as much.* Not fixed in code (checkpoint preserved); fixes 5, 6, 8, 9 and the two missing controls are listed in section 8.

## 2. Why 17 of 19 numbers were read but only 10 registered (F-tiles, no time limit)

21 plate views (19 numbers; two numbers worn by two riders in the sample). The tracker needs 3 confident reads that are a clear
majority on one tracked plate.

| Outcome | Riders | Cause by stage |
| --- | --- | --- |
| Registered inside the hand-marked window | 10 (A5, A6, A7, C1–C7) | ok |
| Right number registered, scored wrong: **hand window too narrow** | 2 (A1, B2) | **Scoring/truth.** These are start grids: riders stay on screen 10–20 s; A1's number is read from about 3 s before its hand window, B2's from 12 s before, 3 reads each time; later sightings are flagged repeats by design. Likely right in reality; the owner should confirm on the footage |
| Read on only 1–2 frames (3 needed) | 3 (A2, A3, A4) | **Frame selection / reads**: plate readable briefly only |
| Read on 2 frames, but a longer listed number contains it | 2 (D1, D2) | **Tracking rule, intended**: refuses to register a short number that could be part of a longer one |
| 3 right reads but outvoted by misreads on the same track | 1 (C8) | **OCR** (no-majority) |
| Plate located, never read right | 1 (B1) | **OCR recognition** |
| Nothing read on the plate | 2 (D3, D4) | **Plate detection** |

So 17/19 ("any frame in the clip") is generous: counted per plate view it is 18/21 with at least one right read in the window, but
only 13 have 3 or more. The honest gap: 2 scoring artefacts, 5 below the 3-read rule, 1 outvoted, 3 never read. v5 baseline is the
same shape (10 registered, 2 artefacts, 6 below the rule, 3 never read).

## 3. Start-list context and confidence (no guessing), offline replay

`bench/context.ts`, `reports/riders/context.md`. Found strict / any-time, wrong registrations (verified numbers only are listed):

| Rule | F-tiles | v5 mobile | v6 tiny |
| --- | --- | --- | --- |
| current: 3 reads, start list | 10 / 12, wrong 16 | 10 / 12, wrong 10 | 10 / 11, wrong 7 |
| no start list | 11 / 12, wrong 17 | 10 / 12, wrong 11 | 10 / 11, wrong 7 |
| list + 2 reads at ≥0.90 or ≥0.95 when nothing else was read | no change | no change | no change |
| 2 reads | 12 / 14, wrong 26 | 12 / 14, wrong 20 | 10 / 11, wrong 12 |
| 2 reads, confidence ≥0.9, list | 11 / 13, wrong 18 | 10 / 12, wrong 13 | 10 / 11, wrong 9 |

- Lowering the read count gains 2 riders and costs 6 to 10 more wrong numbers: **not acceptable for registration**.
- The existing "quick" rule (2 sure reads of a listed number) gains nothing on this data.
- **Nearest-listed-bib correction must not be used:** of wrong reads at ≥0.8 confidence, only 1–2 were one character from a single listed
  number and that suggestion was *wrong* (0 of 1 right); most had no listed number near (22 of 24 for F-tiles). Start-list context cannot repair misreads.
- Confidence is a weak guide: for F-tiles reads on verified plates at 0.9–1.0 were right 46 times and wrong 20 (v5: 46 / 6); at 0.8–0.9, 4 / 4. A
  confident wrong read is common, so a high confidence cannot replace the 3-read majority.
- Most "wrong" registrations (16 of F) are numbers no verified rider wore: cut-off fragments of listed numbers (for example a 1-digit
  piece of a 3-digit number) and 7xx look-alikes in the large grid. Because the start list in this test is only the 19 verified riders, some
  may be real unverified riders: **wrong is an upper bound** until the other plates are verified.
- Recommended policy (to implement after approval, not built): with a complete start list, a read that is **not a listed number** is
  never registered; it goes to a review list ("unlisted number"), as does any read that is a fragment of a listed number. Ambiguous
  numbers are shown as candidates with evidence and are confirmed by a human; the system never substitutes a number.

## 4. Perspective correction by plate corner detection

`tests/perspective.py`, `tests/perspectiveOcr.mjs`. Upper-bound test: the hand box only places the crop; corners are found automatically
(colour clustering, plate region, convex quadrilateral fit), the plate warped to a front view, and the **same engine** reads the plain and
the rectified crop. Nothing is trained.

- A usable quadrilateral on 18 of 21 plates (failures: pink plate against clutter, plate merged with a background of similar colour). Median tilt 4.8°, worst
  16°, median keystone (long/short edge) 1.33.
- v5 mobile: plain 10 right / 1 wrong of 21 → rectified 12 / 1; v6 tiny 7 → 8. Two plates gained, none lost, on 21 plates: encouraging, not proof.
- Gains are limited because most plates here are only mildly oblique; real oblique, fast-moving plates are what the phone matrix will test.
- Classical corner finding is fragile on pink or coloured plates in clutter. A trained corner/keypoint head is the realistic path (section 6) and needs plate
  data that is not the evaluation set.

## 5. Advanced-model benchmark preparation (nothing uploaded)

`tests/crops.py` writes 21 tight crops (plate + 20 % margin), shuffled, anonymous names, no metadata, into git-ignored
`datasets/external-benchmark/`: `crops/`, `upload-manifest.json` (file names only), `PROMPT.txt` (JSON-only answer, "never guess missing
digits"), `answers-private.json` (local only). `tests/score_external.py responses.json` scores right / wrong / abstained. The 14 uncertain
plates are excluded. **Sending these crops to GPT or Gemini needs the owner's explicit approval**: they are images of real
participants' bibs taken from private footage and would leave this machine.

## 6. Dedicated bicycle plate detector: research

Search findings (to verify before use, licences especially):

- **Bib datasets:** RBNR (MIT CSAIL page: 217 images with ground-truth bib numbers, finish-line style marathon images, face-first method), TGCRBNW
  (ICPR 2021, ULPGC: over 3,000 samples from more than 400 people, day and night, "in the wild"; the harder benchmark), a Roboflow
  "Marathon_Number_Detection" detection dataset (listed under CC BY 4.0), and a commercial sample set (Training Data Pro). All are running bibs on
  torsos, not bicycle frame/handlebar plates in oblique motion. **I found no ready bicycle-plate detector or cycling plate dataset.**
- **Corner / rectification methods (car plates, transferable ideas):** keypoint or heatmap corner regression followed by a perspective warp,
  for example a detector + pose-machine alignment pipeline, WPOD-NET / IWPOD-NET style warped-plate detectors, CDCC-NET corner detection, and
  vertex regression with inverse perspective transform. Same recipe fits plates: detect → 4 corners → warp → read.
- **Small detectors:** YOLOX-nano/tiny (already in this harness, Apache-2.0 as far as I know), PicoDet and NanoDet (Apache-2.0, to verify), YOLO
  from Ultralytics (AGPL-3.0: not usable commercially without a paid licence). Export to ONNX fits onnxruntime-web already used.
- **Recommended path (after approval):** fine-tune YOLOX-nano as a "plate" detector (one class, then 4 corner points), training data = public bib sets for
  pre-training (licence checked) + the owner's other, non-evaluation footage annotated by hand + synthetic oblique renders; keep the 21 plates / 4 clips
  as a test set only; measure localisation recall and plate-to-read rate against current Strategy F with detector-pixel and compute controls.

## 7. Android HTTPS harness

Started: Vite harness, PID 10536, `https://192.168.10.21:5190/` (Wi-Fi). Local request checks: page 200, footage and reports blocked (404).
Self-made certificate (valid to 2027-01-15): on the phone choose Advanced → Proceed. The test matrix is `docs/PHONE-TEST.md`. Stop it when finished.

## 8. Suggested next steps (not started)

1. Add the two missing controls (baseline detector at 2560/3072; recorder `maxBoxes` equal) and rerun the comparison.
2. Fix rotated-box mapping (use the plate's rotated rectangle, clamp), single contrast application, bitmap try/finally; pure-function mapping test.
3. Owner: confirm the two window artefacts (A1, B2) and review the 14 uncertain plates; provide finish-line and group footage.
4. Owner decision on the external-model benchmark upload and on a plate-detector dataset effort.

## 9. Fair control: higher-resolution single pass against Strategy F (same 13 frames, 21 plates, same recogniser and scorer)

`node tests/strategyF.mjs --hires` writes `reports/strategyF/hires.md`. Two tiles at 1536 run the detector on about twice the pixels, so the pixel-matched control is one pass at 3072.
Counted "right" = number read at ≥0.8 on the plate; the strict column (right and no wrong read on that plate, QA finding 3) is identical here.

| variant | right | wrong | stray numbers | ms per frame |
| --- | --- | --- | --- | --- |
| single pass 1536 (baseline) | 9 | 2 | 8 | 855 |
| single pass 2048 | 10 | 1 | 10 | 1,477 |
| single pass 2560 | 10 | 0 | 9 | 2,246 |
| **single pass 3072** | **12** | **0** | 11 | **3,104** |
| two tiles at 1536 (Strategy F) | 12 | 1 | 11 | 2,849 |
| two tiles at 2048 | 11 | 1 | 13 | 5,059 |

Result: **a single higher-resolution pass reads as many plates as two tiles (12 of 21), with no wrong number, at about the same cost.** The tiling gain on this sample is a
resolution effect, not a localisation effect. The corrected statement: *more detector pixels help reading; tiles are one way to buy pixels, not a better locator.* Strategy F's
tilt, contrast and second-recogniser variants are unaffected by this control and remain unproven. Caveats: 13 frames, 21 plates, differences of 1 to 3 plates; a single pass at 3072 costs
about 3 s per frame on this PC and has not been measured on a phone (memory use at that size is the real question); end-to-end pipeline use of a 3072 pass was not run.

## 10. Order and timestamps (contract and test)

Crossing order and times come only from capture timestamps and the object track; recognition completion order cannot change them. `tests/order.test.ts` (2 tests, passing): the order of
crossings is identical for any input order, and a plate recognised later keeps its earlier capture time and sorts before a plate recognised first. Requirement recorded as B-13.

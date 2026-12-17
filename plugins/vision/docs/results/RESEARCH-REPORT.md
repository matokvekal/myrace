# VISION POC: consolidated research report (2026-12-17, Strategy F added)

Isolated experiment (`plugins/vision`, branch `feature/camera`). Nothing here is integrated with COMMISSAIRE CORE,
merged or deployed. All measurements are on one PC (i7-4770, Chromium WASM). **No phone has been measured yet.**
Real-footage details and per-engine tables: `real-footage.md`; generated tables sit in git-ignored `reports/`.
Real videos, frames and annotated pictures are never committed (`footage/`, `reports/annotated/` are ignored).

**How much to trust it.** The real-footage set is four phone clips: 19 riders whose number I verified by eye
(plus 14 plates flagged for the owner's review that are not scored) and 4 judged crossings. One person (me)
made the truth from frames. Read counts, not percentages. Synthetic results are a regression test, not a forecast.

## 1. Recognition models

Two separate questions, always measured apart.

**Speed** (this PC, one crop; the detector dominates a frame):

| model | params / size | recognise one crop (1 thread / 4) | detector at 1536 |
|---|---|---|---|
| PP-OCRv6 tiny | 6 MB | 25.7 / 13.7 ms | 160 ms + 15 ms per box |
| PP-OCRv5 mobile English | 13 MB | 75.9 / 33.7 ms | 310 ms + 45 ms per box |
| Dedicated numeric (digits-crnn, ours) | 0.52 M params, 2.1 MB | 6.5 / 3.3 ms | (v6 detector) 131 ms + 4 ms per box |

**Accuracy on held-out synthetic crops** (2100 crops, 38 unseen font families, never used in training or
checkpoint choice; a read counts at confidence 0.8):

| model | correct | wrong | no read |
|---|---|---|---|
| digits-crnn | 96.2% | 0.8% | 2.9% |
| v5 mobile, numeric-only decoding | 95.4% | 1.5% | 3.1% |
| v6 tiny, numeric-only decoding | 94.1% | 1.6% | 4.3% |
| v5 mobile | 94.0% | 1.4% | 4.6% |
| v6 tiny | 93.6% | 1.5% | 4.9% |

Caveat: the font split is by family, not by style, so 96% is optimistic. The numeric model is weakest on strong
perspective (94.5%).

**Accuracy on the real best frame** (plate hand-cut, 21 plates with a certain number, `tests/oracle.mjs`):

| model | right | wrong number | no read |
|---|---|---|---|
| v5 mobile English | 11 | 1 | 8 |
| v6 tiny | 7 | 0 | 13 |
| digits-crnn | 6 | 1 | 13 |

Numeric-only decoding changed nothing on real plates. **Synthetic ranking did not carry to real plates**: the
numeric model is first on synthetic and last on real; v5 mobile is the best reader on real footage but the slowest.
Not yet established why (hypothesis only: the training renders are flat plates 20 to 52 px high, real plates are
folded, tilted, crossed by arms and cables, and up to 116 px). After a review finding, the numeric model's input
resize was fixed (smoothing was lost before the canvas resize) and everything was re-recorded; its real-plate
result moved from 5 to 6 right and 2 to 1 wrong, no change in conclusion.

## 2. Frame-processing strategies

Synthetic set (8 scenarios, 55 passages incl. 1/2/4/6/10/20 riders, overlap, oblique), v6 tiny 1536, speed
relative to this PC. Found of 55 (precision 96% for all; 0 duplicates):

| strategy | PC | 2x slower | 4x slower | median delay at PC | longest backlog at 4x |
|---|---|---|---|---|---|
| Baseline A (frozen original) | 47 | 14 | 0 | 0.8 s | 0.7 s |
| A latest frame (fixed) | 47 | 14 | 0 | 0.8 s | 0.7 s |
| B adaptive burst | 50 | 49 | 49 | 2.7 s | 23 s |
| C rolling buffer, retrospective | 50 | 50 | 50 | 3.8 s | 24 s |
| D tracks, best frame per rider | 50 | 49 | 45 | 2.5 s | 14 s |

The fix to the tracker made baseline A and A identical on these scenes; Baseline A is kept byte-identical to tag
`vision-baseline-a` (only an import path differs). Six overlapping riders (overlap-6) remain unsolved by every
strategy (at most 1 of 6). A real-time latest-frame design collapses at 2x to 4x the PC's processing time; buffering
(B, C, D) holds recall at the price of delay (up to 20 s decision delay, backlog up to 24 s).

Real footage, found of 19, wrong registrations in brackets (the tracker is given the verified numbers as its start
list; time-window scoring; "no limit" = every recorded frame):

| engine | no limit | latest, PC | burst, PC | rolling, PC | tracks, PC | latest, 3x slower | rolling, 3x slower |
|---|---|---|---|---|---|---|---|
| v5 mobile 1536 | 10 (12) | 6 (0) | 8 (6) | 10 (7) | 4 (1) | 1 (1) | 11 (5) |
| v6 tiny 1536 | 10 (8) | 7 (0) | 8 (2) | 9 (6) | 3 (1) | 1 (0) | 9 (3) |
| v6 tiny 960 | 10 (2) | 6 (1) | 9 (1) | 9 (2) | 6 (1) | 2 (0) | 8 (2) |
| digits-crnn 1536 | 9 (14) | 6 (0) | 8 (4) | 8 (8) | 3 (1) | 3 (0) | 8 (5) |

- Latest-frame reads 5% to 48% of frames and finds about 60% of what reading every frame finds. Rolling buffer
  with retrospective reading recovers most of it (8 to 10 against 9 to 10 unrestricted at PC speed), at decision delays of 4 to 17 s on this PC and 9 to 42 s at 3x,
  and an OCR backlog of 3 to 115 s after the clip ends.
- Reading more frames also produces more wrong numbers (blurred plates, partials). v6 at 960 is the most precise.
- Strategy D (tracks) is the worst on real footage (3 to 6 found): rider boxes on crowded, oblique footage merge.
- Without the verified start list the unrestricted result moves by at most 1 rider (digits 9 to 8): the list helps
  little here, because the bottleneck is reading, not confirming.

## 3. Results for each real video

Riders with a verified number, found by the automatic pipeline reading every recorded frame (no time limit):

| clip | what | riders | digits | v5 mobile | v6 1536 | v6 960 | main loss |
|---|---|---|---|---|---|---|---|
| clip-C | mass start, rear view, large flat numbers, overcast | 8 | 7 | 7 | 7 | 6 | one small or blurred plate |
| clip-A | start line, front-oblique, 3 groups, a fall | 7 | 2 | 3 | 3 | 3 | tilted handlebar plates not located |
| clip-B | mass start, about 50 riders, camera moving | 2 | 0 | 0 | 0 | 1 | small pale plates not located |
| clip-D | cross-country, side view, bright sun, panning | 2 | 0 | 0 | 0 | 0 | plates about 60 px; one plate not located, the other read on too few frames or not at all |

A clip with large, flat, sharp numbers (clip-C) is the most readable (7 of 8 found), but it also holds most of the wrong registrations (7 to 8 per engine, 2 for v6 at 960): neighbouring riders' numbers and partial reads; a clip with tilted handlebar
plates (clip-A) or tiny plates (clip-B, clip-D) is not.

## 4. Rider recognition accuracy

Best-frame reading and the pipeline's own reading, 19 riders (read on the hand-picked frame / on any frame /
confirmed on 3+ frames): v5 mobile 9 / 15 / 12; v6 1536 6 / 11 / 11; v6 960 4 / 11 / 10; digits 4 / 10 / 10.
The pipeline finds readable frames the human did not pick: a good frame for a person is not the best for the engine,
so frame choice must be driven by recognition confidence.
Representative annotated frames (local only, never committed): `reports/annotated/`, generated by
`python tests/annotate.py` (white box = marked plate, green = right read, red = wrong number, cyan = bike box).

## 5. Why riders are missed (19 riders, per engine, every frame read)

| cause | digits | v5 mobile | v6 1536 | v6 960 |
|---|---|---|---|---|
| Plate detection: no plate box on the best frame | 5 | 4 | 5 | 6 |
| OCR: plate boxed, number not read | 4 | 0 | 3 | 2 |
| Frame selection: readable on fewer than 3 frames (3 are required) | 0 | 3 | 0 | 1 |
| Tracking / confirmation: read enough times, not registered | 1 | 2 | 1 | 0 |
| Rider detection | not scored separately (no bike ground truth); in groups several riders merge into one box | | | |
| Crossing detection | no rider lost here; see section 6 | | | |

Plate detection is the largest single loss in every engine, ahead of recognition. The detector misses tilted
handlebar plates and tiny plates; it was built for flat, upright text.
Separately, number attachment fails in bunches: the plates of neighbours fall inside one bike box, so up to three
different numbers are read on one bike and no majority exists. That is a tracking/association fault.

## 6. Crossing order and timing (identity never used)

Judgeable only in one clip (a start tape in clip-A): 4 crossings, 23 to 48 frames apart (0.77 to 1.6 s), ±1 to 3 frames of judgement.
No other clip has a visible line, so **no order is claimed for them**.

| detector | front point | found | time error median / max | pairs in right order |
|---|---|---|---|---|
| YOLOX-tiny | box corner, direction of travel | 4/4 | 29 / 42 ms | 6/6 |
| YOLOX-tiny | leading tyre edge | 4/4 | 57 / 70 ms | 6/6 |
| YOLOX-tiny | box centre | 4/4 | 114 / 154 ms | 6/6 |
| YOLOX-nano | corner / tyre / centre | 4/4 | 48, 70, 166 ms median | 6/6 |

- All order pairs are right because the crossings are at least 23 frames (0.77 s) apart: this test cannot separate the methods
  by order, only by time. The box centre is 3 to 5 frames late; the corner is within about one frame.
- Whether the leading edge of the **front wheel** can be found reliably is **not demonstrated**: the tyre heuristic
  was worse than the box corner here and falls back to the corner when it finds no tyre (how often was not counted).
- 9 to 16 further crossings are reported that match none of the four (start line-up, riders on the tape, split
  tracks): a rider filter would be needed before calling anything a finisher.
- Time errors beyond 1 s would not be counted as a match (censoring); none of the four reached it.
- Order never depended on OCR: a crossing is stamped from the original frame timestamp and the number is attached
  afterwards by track. Number attached correctly for 1 of 2 verified riders with one engine, 0 of 2 with the others.

## 7. Multiple riders crossing simultaneously

**Not tested on real data.** No clip contains two riders in one frame at a visible finish line, a six-rider group
finish, an overtake on the line, or one rider hiding another's front wheel at the line (one such occlusion exists in
clip-A and its rider is reported with ±3 frames uncertainty). The code reports a "tied" order when two crossings are
within the timing uncertainty (unit-tested on synthetic tracks only). On the synthetic scenes six overlapping riders
are not resolved by any strategy. **Footage with a visible finish line and group finishes is needed.**

## 8. Performance and recognition latency

- This PC, full frame, v6 tiny 1536: 160 ms detect + 15 ms per plate; v5 mobile 310 + 45; numeric 131 + 4.
  960 px detection is 60 ms (2.5x faster) and, on real footage, finds as many riders as 1536 with fewer wrong ones.
- Decision delay (seen to registered), real footage at PC speed: latest 1 to 3.5 s, burst 2 to 10 s, rolling 4 to 17 s,
  tracks 3 to 8 s; at 3x slower: 3 to 42 s. Rolling-buffer backlog after the end: up to 115 s (v5 at 3x).
- Phone speeds are assumptions (multipliers). The harness measures them for real on Android.

## 9. Remaining limitations

1. No phone measurement; no real group finish; the verified-number sample is 19 riders, four clips.
2. Truth made by one person from frames; 14 plates unconfirmed and excluded (owner review: `footage/review.jpg`).
3. Plate detector is the main loss on tilted/small plates; the numeric recognizer needs real-plate training data
   (training renders cover plate heights 20 to 52 px only).
4. Association of a number to a rider in a bunch is unsolved (plate must be tracked and joined to the bike by motion).
5. Front-wheel edge unproven; only one judged crossing sequence; crossing time matches are capped at 1 s.
6. Replay uses a fixed 30 fps clock, not each frame's recorded time; sub-0.8-confidence reads are dropped
   before the tracker; association uses 2 reads (the tracker 3), disclosed in the generated reports.
7. Duplicate bike boxes create a second track that is suppressed as a repeat (documented trade-off).
8. Time-window scoring is coarse for riders in one group (they share broad windows).

## 10. Strategy F: better plate localisation instead of a better OCR model

Question: does improving where the plate is looked for, and how the picture is prepared, help more than replacing
the recogniser? Method (`recognition/plateLocalizer.ts`, `tests/strategyF.mjs`): the text detector is run on several
views of the same frame (two overlapping halves of the band at higher scale; the band rotated by a few degrees as a
cheap tilt/perspective correction; more contrast), every view is read, reads are mapped back and merged; an optional
second recogniser re-reads only uncertain boxes. The recogniser stays the PP-OCRv5 Mobile baseline. Nothing is
trained; every existing strategy and engine is kept.

**Test 1: the hand-chosen best frame, whole band, the plate must be found by the system** (13 frames, 21 verified
plates; right / wrong number / strays = confident numbers away from every marked plate; this PC):

| variant | right | wrong | strays | ms per frame |
|---|---|---|---|---|
| A: PP-OCRv5 baseline | 9 | 2 | 8 | 1500 |
| A': replace the recogniser with PP-OCRv6 tiny | 6 | 1 | 6 | 750 |
| A'': replace it with the numeric model | 4 | 0 | 6 | 670 |
| F1 looser detector thresholds | 8 | 2 | 8 | 1450 |
| F2 contrast x1.5 | 9 | 1 | 8 | 1540 |
| **F3 two tiles** | **12** | 1 | 11 | 3200 |
| F4 tilt views +-20 | 10 | 2 | 11 | 3390 |
| F5 tilt views +-12 and +-25 | 12 | 1 | 13 | 6080 |
| F6 loose + tiles + tilt +-20 | 12 | 2 | 21 | 8980 |
| F7 F6 + contrast | 11 | 1 | 22 | 9500 |
| F8 F6 + numeric model for uncertain boxes | 12 | 2 | 52 | 9110 |
| F9 F6 + PP-OCRv6 tiny for uncertain boxes | 13 | 1 | 23 | 9940 |

- Improving localisation beat replacing the recogniser: tiles take 9 to 12 right where a different recogniser takes
  it to 6 or 4. Looser thresholds and contrast alone did nothing; tilted views help only a little (one plate).
- A second recogniser for uncertain boxes: the numeric model rescued 31 boxes and produced 52 strays (it invents numbers);
  PP-OCRv6 tiny rescued 3 and added one plate. Not worth it as built.
- Many plates were never found by any variant (tiny plates, and several larger, tilted, partly covered ones).
  Tiles cannot fix a detector that does not know what a plate looks like.
- Cost: tiles double the work, tilt views multiply it by up to 6.

**Test 2: the whole pipeline on all recorded frames** (F3 "tiles" recorded on all four clips, then replayed through
the same strategies; 19 riders):

| | PP-OCRv5 baseline | F3 tiles |
|---|---|---|
| read on the best frame / any frame / 3+ frames | 9 / 15 / 12 | **12 / 17 / 13** |
| registered, every frame, no time limit (wrong) | 10 (12) | 10 (18) |
| real time at this PC speed: latest frame | 6 (0) | **0 (0)** |
| burst / rolling / tracks at this PC speed | 8 (6) / 10 (7) / 4 (1) | 7 (4) / 9 (12) / 2 (0) |
| rolling: decision delay / backlog after the clip | 17.5 s / 38 s | 47 s / 133 s |

- Localisation made more riders **readable** (any frame 15 to 17, best frame 9 to 12) but did **not** make more riders
  **registered** (10 and 10), and it added wrong registrations (12 to 18). Reads of the right number exist for riders
  the tracker still does not confirm (needs 3 reads of the same number; the new reads are often single).
- At twice the processing cost the live "latest frame" design finds nothing (each frame takes longer than the rider is
  in view), and the buffered designs need 47 s to decide. On a phone this would be worse.
- Verdict: **better localisation is the right direction (it beat swapping the OCR), but this heuristic version is not
  a win end to end.** Not tried: a trained plate detector (needs labelled plates: only the 33 evaluation boxes and
  synthetic scenes exist, and the evaluation boxes must not be trained on); locating the plate once per rider and
  reading it in only the best frames (this is what Strategy D should do with a plate-aware detector); confirmation that accepts
  fewer reads when the number is on the start list.
- "Automatic perspective correction" was implemented only as rotation of the view. A real homography needs plate
  corners, i.e. a polygon detector; the current text detector yields axis-aligned boxes. Not done.
- Best-frame selection from the rolling buffer is Strategy C+D already in the harness; with F it was not better.

In the Android lab: "plates: F tiles" and "F tiles + tilt" switches apply to A, B and C (full-frame reading); D
reads boxes it found itself and does not use them.

## 11. Independent QA validation

Round 1 (independent read-only reviewer, no shell): 13 findings, 3 major. Fixed: scoring by number only (now by
number **and** the rider's time on screen), undisclosed start list (disclosed in every report, plus rows without
it), numeric-model preprocessing mismatch (fixed and re-recorded), truncated-reads flag, LAN server exposing footage
(now denied), real numbers and file names in committed docs (redacted), unsupported claims (softened), missing-model
warning. Kept and disclosed: items 3 to 8 of section 9. Baseline A verified identical to its tag. No training/test
leakage found. Round 2 (second independent reviewer): verified the scoring logic, the numeric preprocessing (resize then normalise
in both training and browser; the browser's "high" resampling is still not PIL bilinear, a small unquantified
difference), the LAN deny list (from the Vite 6.4.3 code, not a live request), no real numbers or file names in
committed docs, no videos tracked, Baseline A identical to its tag (checked by hand: the tag has no baseline/ folder),
and every switch named in the phone matrix. It found number errors in these docs (corrected), a scenario-window
detail in `bench/real.ts` (set explicitly now; results unchanged on re-run), and a regex that misclassified unknown
plates of more than one digit (fixed). Per-crop speed figures in section 1 come from an earlier `tests/recognizers.mjs --only speed` run on this PC; that report was not regenerated in the final
run (`node tests/recognizers.mjs --only speed` repeats it). Not independently run: the phone itself.

> **Caveats added after independent QA of Section 10:** the winning variant was chosen from 12 on the same 21 plates (the 9 to 12 gain is 3 plates, none lost); the two-tile run also doubles detector pixels and compute and the control at a higher single detector size was not run; the pipeline baseline was recorded with `maxBoxes 24` against 40 for F. Read "localisation beats swapping the OCR model" as suggestive only. Details and the per-rider registration analysis: `FOLLOWUP-STRATEGY-F.md`.
> **Update (fair control):** a single detector pass at 3072 px read 12 of 21 plates with no wrong number at about the same cost as two tiles (12, one wrong). On this sample the Strategy F tiling gain is a resolution effect, not better localisation. See `FOLLOWUP-STRATEGY-F.md` section 9.

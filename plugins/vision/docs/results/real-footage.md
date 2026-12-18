# Real race footage: comparative report (2026-12-17)

Four phone recordings from the footage folder (originals only read; frames, truth and recordings sit in git-ignored
`footage/` and `reports/`; no picture is in this file). Generated tables: `reports/real/results.md`,
`reports/oracle/results.md`, `reports/recognizers/`. Everything ran on this PC (i7-4770, Chromium WASM). **No phone.**

**Read the counts, not the percentages.** Four clips, 19 riders with a number I verified by eye (21 plate crops),
4 judged crossings. One person (me, from the frames) made the truth; 14 plates are marked for your review in
`footage/review.jpg` and are never counted as right or wrong.

## The clips

| clip | what | size, fps, length | angle / light | rider speed | number visibility |
|---|---|---|---|---|---|
| clip-A | start line, 3 groups, one fall | 2160x3840 portrait, 30, 20 s | front-oblique, overcast, hand-held | slow (start) | tilted/curved handlebar plates, partly hidden by arms and frames; 3 clear plates |
| clip-B | mass start, about 50 riders | 2160x3840 portrait, 31, 31 s | front-oblique, overcast, camera moves | slow | small pale plates, most unreadable |
| clip-C | mass start from behind | 2160x3840 portrait, 30, 11 s | rear, overcast | slow | large flat back numbers: the readable clip |
| clip-D | cross-country | 3840x2160 landscape, 30, 6 s | side, bright sun, panning | fast | 60 px green plates; white back numbers |

## 1. Can the engine read the number when given the best frame? (tests/oracle.mjs)

Detector plus recognizer on each hand-cut plate, 21 plates with a certain number, accepted at confidence 0.8:

| engine | read right | wrong number | no read |
|---|---|---|---|
| PP-OCRv5 mobile English | 11 | 1 | 8 (+1 right below 0.8) |
| PP-OCRv6 tiny | 7 | 0 | 13 (+1 below 0.8) |
| Dedicated numeric (digits-crnn) | 6 | 1 | 13 (+1 below 0.8) |

Numeric-only decoding changed nothing here. On the flat rear numbers of clip-C every engine reads most plates; on
tilted handlebar plates (clip-A, clip-B) and tiny plates (clip-D) most reads are empty. Where there is no read at all,
the **text detector found no plate**: 4 to 6 of the 19 riders per engine are "plate not located even on the best
frame", the largest single cause, ahead of "found but not read" (0 to 4).

The numeric model was the best engine on synthetic crops (96.2% right, 0.8% wrong, 4x faster than v5) and is the
**worst or second-worst on real plates** (6 of 21 against 11 for v5). Synthetic success did not carry over. Not
tested why; likely the training renders (flat plates 20 to 52 px high) do not cover curved, folded, tilted plates
and arms across digits. These numbers are after the resize-smoothing fix found by the independent review.

## 2. Can the automatic pipeline find and use that frame? (bench/real.ts)

Same 19 riders, scored by number **and** time on screen (a number worn by another rider, or outside the rider's
time, is wrong). "Any frame" = the engine read the number on at least one recorded frame:

| engine | read on the hand-picked frame | read on any frame | confirmed on 3+ frames |
|---|---|---|---|
| v5 mobile English 1536 | 9 | 15 | 12 |
| v6 tiny 1536 | 6 | 11 | 11 |
| v6 tiny 960 | 4 | 11 | 10 |
| digits-crnn 1536 | 4 | 10 | 10 |

- The pipeline finds readable frames that my best-by-eye frame was not: **best for a human is not best for the
  engine**. Frame selection should be driven by recognition confidence, not by looks.
- Misses split into: plate not located (tilted plates, tiny plates), plate located but not read, read on only 1-2
  frames (needs 3), and 1 to 2 cases lost in tracking.
- Every frame read, no time limit: v5 10 found (12 wrong), v6-1536 10 (8), v6-960 10 (2), digits 9 (14).
  Precision on this footage is poor except for v6 at 960. The tracker was given the verified numbers as its start
  list; without it the result moved by at most one rider (digits 9 to 8, others unchanged).

## 3. Unrestricted against real time (this PC, and 3x slower as an assumption)

Found of 19 (wrong registrations); all engines are in `RESEARCH-REPORT.md` section 2 and `reports/real/results.md`:

| strategy | v5 PC | v5 3x slower | v6 PC | v6 3x slower |
|---|---|---|---|---|
| every frame, no time limit | 10 (12) | - | 10 (8) | - |
| baseline A and A latest | 6 (0) | 1 (1) | 7 (0) | 1 (0) |
| B burst | 8 (6) | 6 (3) | 8 (2) | 6 (0) |
| C rolling buffer | 10 (7) | 11 (5) | 9 (6) | 9 (3) |
| D tracks | 4 (1) | 2 (0) | 3 (1) | 4 (0) |

- Real-time "latest frame" looks at 5-48% of the frames and finds about 60% of what unrestricted reading finds.
  The live design loses riders when OCR is slower than traffic, as on synthetic scenes.
- B and C recover most of it by reading later. C gets close to the unrestricted result (8-10 against 9-10), with a decision delay of 4-18 s
  on this PC and 23-42 s at 3x, and a backlog still running 15-115 s after the clip ended. More reads of the same
  blurred plates also produce more wrong numbers (up to 8 wrong on 19 riders).
- D (tracks) did worse here than on synthetic data (3-6 found): rider boxes on crowded, oblique footage merge.
- Why individual riders are missed, in order of count: the detector does not find the tilted/tiny plate (4-6 riders
  per engine); the plate is found but unreadable; the plate is read on too few frames; then, rarely, tracking.

## 4. Crossing order and time (numbers never used)

Judgeable only in clip-A (a start tape): four riders, frames 436, 459, 507, 538 (+-1 to 3 frames), 23 to 48 frames
apart. clip-B, clip-C, clip-D have no usable line, so **no crossing order is claimed for them**. The others in clip-A
(start line-up, rider that left the picture, hidden riders, a fall) are reported unorderable, not guessed.

| detector | front point | found | time error median / max | pairs in right order |
|---|---|---|---|---|
| YOLOX-tiny | box corner, direction of travel | 4/4 | 29 / 42 ms | 6/6 |
| YOLOX-tiny | leading tyre edge | 4/4 | 57 / 70 ms | 6/6 |
| YOLOX-tiny | box centre | 4/4 | 114 / 154 ms | 6/6 |
| YOLOX-nano | corner / tyre / centre | 4/4 | 48 / 70 / 166 ms | 6/6 |

- Order is right in every point type because the crossings are at least 0.77 s apart. The test cannot separate them
  by order; it separates them by time: **the centre is 3-5 frames late, the corner is within about one frame (33 ms)**.
- The leading-tyre heuristic did **not** beat the box corner here; where it finds no tyre it falls back to the corner (how often was not counted). Whether the front wheel's leading edge can be found reliably is **not demonstrated**.
- 9-16 further crossings are reported that match none of my four (the start line-up, riders already on the tape,
  split tracks). They need a rider filter before they could be called finishers.
- **Not tested for lack of footage:** two riders crossing within one frame, six riders in a group, one rider hiding
  another at the line, an overtake on the line. The code reports a "tied" order when two crossings fall within the
  uncertainty (unit-tested on synthetic tracks only). No real clip contains these cases; please supply some.
- Crossing times further than 1 s from the judged frame would not be matched (none reached it); replay assumes a fixed 30 fps clock.
- Number attached to a crossing (BIB read after the crossing, matched by track): works for 1 of 2 verified riders
  with one engine and only with the YOLOX-tiny tracks (v5 mobile, one rider); with every other engine and with nano, 0 of 2 (the numeric model attached a wrong number to one rider).
  Cause: in a bunch one bicycle box holds several riders' plates (one rider's plate sits inside the next rider's box), so the numbers read on
  that bike are mixed (up to three different numbers on one bike) and no majority exists. A plate must be tracked itself
  and joined to the bike by motion; the "plate inside the box" rule is not enough. OCR order never decided position.

## What to conclude

1. Synthetic results do not predict real footage. Do not read any synthetic percentage as race readiness.
2. On this footage the text detector is the largest single loss (tilted and small plates), before the recognizer.
3. v5 mobile English is the best reader here; the new numeric model is the best on synthetic and last or second-last on real.
4. Buffering and later reading (B, C) are the only designs that kept recall on a slower device; they cost delay and
   wrong numbers. Real-time latest-frame reading is unsafe on slow devices.
5. Timing from a front point on the box corner is within a frame on the one usable clip; the centre is not.
   Order of near-simultaneous riders is not yet tested on real data.
6. Next, in order: your review of the 14 flagged numbers; footage with a visible finish line and group finishes;
   a plate detector trained on real plates; a phone measurement.

# VISION POC baseline and results (2026-12-16)

PC: i7-4770, GeForce GT 710, headless Chromium, WASM with 4 threads. **No phone has been used yet.** All numbers
below are from synthetic scenes unless said otherwise: they compare settings, they are not course accuracy.

## Baseline A

The original engine and frame policy. Two references:
- **As first built** (git tag `vision-a0-prefix`): the table below.
- **After the review fixes** (tag `vision-baseline-a`, strategy "A: latest frame only" in the harness): same
  models and frame policy, corrected tracker and scoring.

### As first built: `tests/bench.mjs`, 8 riders, 3 real-time runs (`reports/bench/baseline.json`)

| engine | stills read (of 48) | wrong on stills | found, every frame | found in real time (of 24) | frame median |
|---|---|---|---|---|---|
| v6 tiny, detector 1536 (default) | 47 | 1 | 8/8 | 21 | 220 ms |
| v6 tiny, detector 960 | 46 | 0 | 8/8 | 24 | 94 ms |
| v5 mobile English, detector 1536 | 45 | 0 | 8/8 | 13 | 459 ms |

That run scored repeats leniently; it reported no wrong number in real time.

### Earlier checks

- One 10 s AI-generated race clip, riders 21 and 12, every frame at 8 fps: v6 found both, v5 one. In real time the
  results varied between runs (v6: 1 or 2 of 2). Far too small to state an accuracy.
- Angled stills and clips (`tests/angles.mjs`): all plates read up to 45 degrees; marginal at 60, mostly failing
  at 70.
- Synthetic plates 3, 12, 122, 1021 with 777 outside the zone: both model sets read the four, not the fifth.
- Live-camera path with Chromium's fake camera, landscape and portrait-shaped page: three of three, wake lock held.
- WebGPU on this PC's GT 710 gave no answer; backend "auto" now falls back to WASM.

## Frame strategies

See [STRATEGIES.md](STRATEGIES.md).

## Real race footage, numeric model, crossing order

See [results/real-footage.md](results/real-footage.md): four phone clips, hand-made truth, best-frame test against
the automatic pipeline, unrestricted against real time, crossing order and time. Short version: the engines read
far fewer real plates than synthetic ones (best: v5 mobile, 11 of 21 plates on a hand-picked frame); the numeric
model (`training/`, `tests/recognizers.mjs`) is best on synthetic crops and worst on real ones; the box corner
gives crossing times within about one frame on the one usable clip; two-in-one-frame and group finishes are untested.

## Independent review

Two full rounds and a check of the second round's fixes, then a third review of the fixes and of the real-footage
code (2026-12-17, findings below the list). Fixed: riders absorbed into a neighbour's plate,
duplicates hidden from the precision figure, repeat passages after occlusion, report export after Stop, a missing
model cached for good, start-up and stop races, and several faults in the strategies and the replay.

## Known limitations

- No phone: true speed, heat, battery, memory, zoom, autofocus, motion blur and portrait frames are unknown.
- Overlapping plates fail.
- No plate detector: any number inside the zone is read (jerseys, banners).
- Without a start list, a partly hidden number can be registered as a shorter one.
- The portrait zone costs about 3 times more per frame than landscape, and only the 12 largest text boxes are read.
- Times are capture times of the read nearest the reference line. Not finish timing.
- Not wired into the app, so there is no entitlement gate; anyone on the network can open the harness while it runs.

## Regression

The plugin is outside the core's TypeScript, Vitest and Vite inputs and nothing in the app imports it; it no longer
imports anything from the app. The core suite was not run for VISION. CI on `d1112c5` had 1282 unit tests passing
and 2 known intermittent failures.

# VISION: camera BIB recognition (experimental POC, Phase 1)

Disposable plugin. It is **not part of the app**: nothing in `src/` or `server/` imports it, it is in no
production build, and it records nothing in any race.

- [Test on a phone](docs/PHONE-TEST.md)
- [Results, limitations, regression](docs/RESULTS.md)

## Run

```
cd plugins/vision
npm install            # first time
npm run assets         # first time: models (checksum-verified), ONNX Runtime, self-signed certificate
npm run harness        # https://localhost:5180  (VISION_PORT=... for another port)
npm test               # pure logic
npm run test:browser   # real models on synthetic plates, in Chromium
node tests/camera-smoke.mjs   # live-camera path with Chromium's fake camera
node tests/angles.mjs         # angled plates: stills + four moving clips (--v5 for the other models)
node tests/browser-smoke.mjs --video <clip> --manifest <json> [--realtime] [--reads 2]
node tests/bench.mjs --variants "latest;burst:strategy=burst"   # real time, in the browser
npm run evaluate       # every strategy on the recorded dataset (see docs/STRATEGIES.md)
```

## Layout

| Folder | Content |
|---|---|
| `camera/` | rear camera, wake lock, the fixed 80% x 30% zone |
| `recognition/`, `workers/` | PaddleOCR on ONNX Runtime Web, in a Web Worker; engines sit behind `RecognitionEngine` |
| `pipeline/` | frame strategies: capture is separate from OCR, frames keep their capture time |
| `tracking/` | many frames to one passage; unconfirmed numbers are never registered |
| `bench/` | the shared synthetic dataset and the offline replay |
| `evidence/` | one zone picture per passage, on the device only (database `vision-evidence`, newest 300) |
| `harness/` | the test page: image, video file or live camera through the same pipeline |

## Expected manifest

```json
{ "passages": [ { "bib": "21", "fromSec": 0, "toSec": 5 } ] }
```

One entry per physical passage. Image and video runs match by number **and** time (1 s slack). A camera run
shares no clock with what it films, so it matches by number only, and says so. Every reported passage counts
against precision, repeats included, and duplicates are also listed on their own.

Partial numbers: with a start list, a bib that is part of a longer one is confirmed only after the plate has
left. **Without a start list** a short number that is only partly visible can still be registered (reads cut by
the zone edge are ignored, an occluded digit is not detectable). Always load the start list.

## Boundaries (for a later integration, each step needs approval)

- **In:** the wave's start-list bibs, nothing else (no names, no contacts).
- **Out (today):** plugin-local passage events (`eventId`, bib, confidence, capture times on the source's clock).
  They do **not** yet follow `docs/input-sdk-architecture.md`: an adapter must add `schemaVersion`, `adapterId`,
  `deviceId`, wall-clock `observedAt`, `kind` and `sequence`. The plugin never sends lap numbers or positions, and
  never touches stores, IndexedDB of the app, or the server.
- **Before an app import:** the pipeline loop still lives in `harness/main.ts` and would move into a session
  module, and `onnxruntime-web` would have to become an app dependency (removal would then include it).
- **Gating:** the `camera` entitlement (catalog in `src/shared/entitlements.ts`, default OFF) plus a lazy route;
  users without it must not see it or download it. LIVE already reserves `data-live-slot="vision"`.
- **No code dependency on the core.** It borrows the repository's Vite, Vitest, TypeScript and Playwright.

## Removal

Delete `plugins/vision/`. Nothing else refers to it. On a test phone, clear the site data of the harness address
(cached models and evidence pictures).

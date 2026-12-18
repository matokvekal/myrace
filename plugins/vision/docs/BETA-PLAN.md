# COMMISSAIRE VISION BETA: implementation plan (field trial in about 2 to 3 weeks)

Status 2026-12-17: **owner approved the integration on an isolated branch `feature/vision-beta` (cut from main 21fcbba, in worktree `race-pwa-vision`), in five phases with independent QA after each. No merge, push or deploy without approval.**

| Phase | Content | State (2026-12-17, branch `feature/vision-beta`) |
| --- | --- | --- |
| 1 Administration and licensing | entitlements `vision.enabled` (off) and `vision.maxCameras` (0) in Admin Management; env master switch `VISION_ENABLED`; **private beta: only a verified platform administrator can activate VISION, whatever the customer entitlement** (`requireVisionUser`); 404 for everyone else | built; unit tests with a fake database pass; **database tests written (`server/test/db/vision-access.test.ts`) but NOT run: Docker Desktop cannot start here (its WSL disk image is missing)** |
| 2 Race integration | migration 025 (additive, no foreign keys, records itself): `vision_race_settings`, `vision_cameras`, `vision_observations`; mode default COMMISSAIRE_ONLY, CAMERA_ONLY and HYBRID refused (409) in the beta; shadow observations in their own table, never written to races, riders, categories, race_events or the sync queue; wave number carried per observation (client side) | server built; DB test of "official race byte-identical" written, **not run**. **Not built:** automatic wave start/stop following and start-list lookup in the camera UI; CAMERA_ONLY and HYBRID registration (after the trial, by design) |
| 3 Camera operation | camera heartbeat and licence limit (409 `camera_limit`, red cameras free their slot), one evidence camera per race, health green/amber/red; front/rear roles; Model A (PP-OCRv5 Mobile, default) and Model B (PP-OCRv6 Tiny) on identical captured frames in separate lanes, each independently configurable with its strategy; offline observation queue (capped, retried, idempotent); overlay and audio from earlier slices | built in the harness and server; tested: queue, heartbeat client, evidence answers, one real-footage run with both models; **not tested on phones; two models together will load a phone (Model B runs only while A is idle)** |
| 4 Confidence and evidence | judge-only page `/race/:id/vision` (not linked from menus yet): Harvey balls beside BIB and position, explanation, crossing grouping across cameras, Evidence Viewer (request on click, poll, zoom, download, pending/unavailable states, nothing preloaded); evidence broker: memory only, 10 min TTL, caps, no file or database storage; one local photo, 7-day retention | built; component tests pass; **end-to-end with a real phone not done** |
| 5 Field-trial readiness | comparison report: judges (or RFID list) vs cameras, front vs rear, model A vs B, combined coverage, missed / extra / duplicates, bib right / wrong / none, time error, order agreement, confidence statistics, CSV export | module built and unit-tested; **no UI to import RFID or export yet; defaults (windows, thresholds) not validated on real race data** |

**To enable for the owner only (no code or data change needed):** set `VISION_ENABLED=true` on the API, then in Admin Management open the owner's customer and set `vision.enabled` = on and `vision.maxCameras` = N. Everyone else stays at the default (off). **Rollback:** set `VISION_ENABLED=false` (or switch the entitlement off); phase 1 has no migration.

Direction change: from an isolated research harness to an integrated, feature-gated BETA. The research harness is kept as it is.
Not allowed without the owner's approval: merge, deploy, push. Trial mode: **COMMISSAIRE ONLY with cameras in shadow mode** (official results never change).

## 0. Principles (each has a test in its slice)

1. **Shadow by construction.** Camera output is an *observation* in its own table and store. In COMMISSAIRE ONLY no code path turns an observation into an Action, lap, rider change or result. Test: with VISION on and cameras producing observations, the race's riders, laps, results and sync queue are byte-identical to a run without VISION.
2. **Original timestamps.** Every frame is stamped at capture; the stamp travels with the crossing, evidence, observation and report. OCR completion time, upload time and server receive time are stored separately and never used for order or timing.
3. **Capture first.** Capture and crossing detection never wait for OCR, a second model, evidence writing, audio or sync. Secondary-model work is the first thing dropped or deferred.
4. **Reuse, do not copy.** Start list, waves, race state, roles, entitlements and audit come from the existing services. VISION owns only: camera registry, observations, evidence, reports.
5. **Removable.** One folder, one entitlement, one registration point per layer; a removal test is part of QA.
6. **Private by default.** Evidence stays on the phone; export and upload are explicit; no real rider data in logs or reports shared outside the organiser.

## 1. Slices

| # | Slice | Scope | State |
| --- | --- | --- | --- |
| S0 | Camera UX | blue rider box, yellow plate box, green validated, BIB above rider, adjustable black-and-white line with direction, live registration list (recognised vs crossed, timestamp, status), optional beep, HUD (FPS, latency, pending), overlay switch, all from real detector and tracker output | **built** (harness); smoke-tested on real footage (no assertion tests) |
| S1 | Crossing evidence (simplified 2026-12-17, VISION-REQUIREMENTS 11) | one photo per crossing on the front evidence phone, race/crossing/BIB/time, 7-day local retention, limits and cleanup, on-demand retrieval by judge, no automatic upload, no server storage | **local part built** (store, limits, cleanup, getCrossingPhoto, local ZIP); request channel, permissions and viewer pending |
| S1b | Confidence engine | BIB / CROSSING / POSITION levels, policy, Harvey icons, statistics (VISION-REQUIREMENTS 12) | **engine built and unit-tested; not validated on real data; UI, viewer and reports pending** |
| S2 | Camera identity and Strategy G | stable unique id, automatic name, editable name/position, role front/rear; rider first seen at or past the line becomes an *estimated* crossing; late numbers never move a crossing time | **built** (logic tested); heartbeat and health are S6 |
| S3 | Admin and licensing | entitlement `vision` (default OFF), `visionMaxCameras` (default 0); enabled only for the owner's customer; server refuses every VISION route and camera registration without it; audit of changes; UI hidden when off | pending |
| S4 | Race context | load the real start list for the open race; follow wave start, stop and overlapping waves from the race state; numbers outside every active wave are flagged, not assumed | pending |
| S5 | Observation channel (shadow) | server table `vision_observations` (camera, track, crossing time, bib candidates per model, confidence, evidence reference, source = camera) separate from race Actions; offline queue on the phone, ordered sync, idempotent by id | pending |
| S6 | Cameras fleet | registration with the server, heartbeat (last frame, fps, backlog, battery, storage), green/amber/red, per-camera enable and volume of sound, automatic start/stop by race state | pending |
| S7 | Two models per camera | two models/strategies on the *identical* captured frames, results kept per camera and model; capture has priority; if the phone cannot keep up the second model runs later from locally stored frames (deferred queue); capture rate never drops for it | pending |
| S8 | Field-trial reports | compare judges, cameras, models and front/rear/combined; import official RFID results when available; missed riders, wrong numbers, duplicates, order and time accuracy; export | pending |
| S9 | Modes CAMERA ONLY and HYBRID | built behind the same gate, **disabled in the trial**; first valid registration wins through the existing engine path | pending (after the trial) |
| S10 | QA and regression | independent review of every slice, shadow-isolation test, removal test, existing app suites, privacy review, field rehearsal | continuous |

## 2. Design notes

**Strategy G (front and rear).** One pipeline for every camera, independent of any other. Front: early detection, number reading while approaching, tracking to the line. Rear: riders at or near the line, tracking and reading *after* the line, retrospective join of the number to the crossing. Shared rules: rolling frame buffer (recent pictures and zone frames), reads attach to the rider box that held the plate at the read's capture time even after the line, crossing from capture times only, "approach visible" is never assumed (late-sighting estimate, flagged `estimated`, wide uncertainty). A crossing is one record; a number only fills it.

**Evidence (S1).** At the instant a crossing is detected a small picture nearest in capture time is saved with the camera id, track id, time, uncertainty and rider box; the best number picture and each model's result are added when known. Encoding runs off the main thread and skips a moment rather than queueing. Limits default to 500 photos, 200 MB, 14 days (configurable); oldest are removed first. Export is a ZIP (manifest + pictures) after the race. Upload is a later, explicit option.

**Two models per camera (S7).** Frames are captured once, stamped once, and offered to model A and model B in turn. Results are stored under `camera/model`. Capture priority: if either model's queue grows past a bound the secondary model switches to deferred mode (reads stored frames after capture stops or when idle). Reports never mix models.

**Admin (S3).** Reuse `platform_admins`, `account_entitlements` and the catalog in `src/shared/entitlements.ts`. New keys default OFF/0; the owner's customer is enabled through the existing admin screen; the server checks the key on every VISION route and socket and the camera count against `visionMaxCameras` at registration. Future customers: the same keys through licences.

**Observation channel (S5).** Its own migration and table (additive, no foreign key into race tables except ids), its own API, idempotent client-generated ids, server receive time stored separately. Never writes `race_events` Actions. A reader for reports only.

**Field-trial reports (S8).** Inputs: judge registrations (official laps), observations, evidence, optional RFID export (format to be agreed: bib, time). Matching by number and by time window with the capture-time tolerance stated; every metric states its denominator. Combined coverage = union of cameras with duplicate suppression by number and time.

## 3. Schedule (race assumed in 2 to 3 weeks; confirm the date)

| Days | Work |
| --- | --- |
| 1 to 5 (to 12-24) | S3 entitlement and server gate; S4 race context read; S5 migration and API; QA of S0 to S2; phone test of overlay and evidence (owner) |
| 6 to 12 (to 12-31) | S6 fleet and heartbeat; S7 two models and deferred mode; S5 offline queue and sync |
| 13 to 17 (to 01-05) | S8 reports and RFID import; full QA, shadow isolation and removal tests; rehearsal with two phones on recorded or staged riders |
| freeze | release candidate for the trial only after the owner's approval; no deploy by me |

## 4. Risks

Two phones with detector plus OCR plus second model may overload (mitigation: deferred mode, measure on the real phones in week 1); duplicates and track splits in the detector (seen in the first overlay test: 5 crossings reported for 4 true, two of them the same rider); late numbers when plates are hard to read (the research found about half of plates readable); legal and privacy (Terms/Privacy update, signage and consent, evidence handling) must be settled before riders are filmed; the RFID export format and the race date are unknown.

## 5. Needed from the owner

Race date and venue; number of phones, models and Android versions; whether front and rear phones will both film the same line; the two models to compare; the RFID export format; where uploaded evidence may be stored (if anywhere); the consent and signage approach; approval of the Terms/Privacy text (B-15); approval to start S3 on the main application branch (it touches the server and shared code).

## 6. Status 2026-12-18 (branch `feature/vision-beta`, nothing pushed, merged or deployed)

Done and tested: CAMERA button and modal on LIVE, camera page in an iframe (postMessage), HYBRID/COMMISSAIRE ONLY/CAMERA ONLY enforced on the server (`server/src/vision/policy.ts`), camera crossings through the normal `recordLap`/`AddLap` with `source:"camera"`, one passage = one lap across judges and cameras, evidence camera designation, race-menu VISION entry with aggregate health, VISION page (mode, cameras, crossings with confidence, evidence viewer, comparison report, CSV), local beta stack script, DB tests (registration, access, shadow), browser e2e on the real stack.
Not done: physical phone validation, real-footage BIB reading in the embedded page, production packaging of the camera page and models, wave-lifecycle auto-stop of the camera, independent QA review of the last slice, full root regression with VISION off.

# COMMISSAIRE VISION — product requirements

Status: **requirements only. Nothing here is built, integrated or approved for production.**
VISION is a complete commercial and operational module, not an OCR experiment. Source of these requirements: the owner's
instructions of 2026-12-16 and 2026-12-17 (TASK-034, TASK-035). Earlier requirements are kept in section 9, unchanged.

**Gate:** no production integration, merge or deployment until the Track A research results are reviewed and approved by the owner.

## 0. Two development tracks

| | Track A: Vision Engine Research and Benchmarking | Track B: Product Administration, Licensing, UX and Integration |
| --- | --- | --- |
| Goal | Can a phone camera read numbers and crossing order well enough? | Everything needed to sell, authorise, run and audit the module |
| Where | `plugins/vision` (disposable POC, worktree branch `feature/camera`) | Specified here; built only after approval, in the main app and server, behind the module switch |
| Status | In progress (TASK-034) | Documented (TASK-035), PENDING |
| Blocks the other? | Decides which engine and strategy Track B ships | Must not change engine choices; the engine sits behind one interface |

Track A results never depend on Track B code. Track B never depends on a particular OCR engine.

## 1. Administration and licensing (Track B)

- Reuse the existing platform Admin Management system (`docs/admin-management.md`: `platform_admins`, `account_entitlements`,
  catalog `src/shared/entitlements.ts`, audit in `audit_logs`). No second admin system.
- **Initially only the owner's verified administrator account can activate VISION** (a platform admin whose email is verified; granted
  only through the existing server bootstrap path). Nobody else sees or can switch the module on.
- **Future customer-level module licensing:** VISION becomes an entitlement per customer account, default OFF, set by a platform admin.
- **Maximum concurrent cameras** per customer follows the purchased licence (an integer limit stored with the entitlement).
- **Server-side authorisation and licence enforcement.** The server decides: module enabled, camera count within the limit, who may
  configure, who may register. The client only reflects it. Over the limit: the extra camera is refused with a clear reason and
  is audited; cameras already running are not dropped silently.
- **Race manager permissions:** the owner/admin of a race (existing roles, `canManageRace`) chooses the race mode, adds and removes
  cameras, edits camera names and positions, starts and stops VISION for the race. Judges do not configure VISION.
- **Evidence storage and retention settings:** per race (inside what the licence allows): store evidence or not, where (device
  only by default), how long (retention days), when deleted (after the race is approved or after the period). Defaults favour
  the least stored. Deleting a race deletes its evidence.
- Every change (enable, licence, limit, mode, camera added/removed, retention) is audited with actor and time.

## 2. Race configuration (Track B)

Per race, three modes:

1. **COMMISSAIRE ONLY** (default): current behaviour. VISION absent.
2. **CAMERA ONLY:** only cameras register crossings; judges confirm or correct.
3. **HYBRID:** judges and cameras both register. **The first valid registration wins.** The later source is kept as a confirmation
   or a conflict record, never as a second lap.

Rules: the **existing race engine stays the single source of truth**. VISION produces *proposed registrations* (rider, source,
camera, time, confidence, evidence reference) and submits them through the same path a judge's tap uses. No lap, ranking or
finish logic is duplicated in VISION. Disabled by default; a race that never selects a camera mode is unchanged.

## 3. Camera management (Track B)

- **Multiple independent smartphones**, each its own camera. No camera depends on another.
- **Automatic camera names** ("Camera 1", "Camera 2", …) and a **unique device ID** per phone and race. Optional position
  (for example finish line, left side, right side, hill) and **editable names**.
- **Heartbeat and processing health** sent to the server: last frame time, frames processed per second, OCR backlog, queue
  size, battery level, temperature if available, last evidence write, last sync.
- **Operational indicators:** green (healthy), amber (degraded: slow processing, backlog, weak connection, low battery), red
  (failed: no heartbeat, camera lost, processing stopped). The thresholds are settings, documented, and shown to the race manager.
- **Automatic start and stop** following race state (wave started, last wave finished, race finished). A manual override exists.
- **Automatic handling of overlapping waves:** a crossing is attributed using the start list of every wave that can be on the
  course at that time. Numbers are checked against all active waves; a number outside every active wave is flagged, not registered.

## 4. Race operation (Track B)

- **Camera source indicator** in results and the rider history: manual, voice, keypad, camera (with camera name). In HYBRID the
  source of the winning registration and the later confirmation are both visible.
- **Local evidence capture** on the phone (cropped frames around the crossing), linked to the registration. Not uploaded unless
  the race's evidence setting says so.
- **Offline registration queue** on the phone: registrations and evidence references are stored locally and survive reload.
- **Reconnection and synchronisation:** when the connection returns the queue is sent in order; the server applies the
  existing duplicate and ordering rules. Late registrations keep their original timestamp.
- **Judge versus camera accuracy reports** per race: matched, camera-only, judge-only, disagreements on rider, time difference
  distribution, uncertain recognitions, missed riders by cause where known.
- **Crossing order is independent of OCR completion order.** Position comes from the crossing time (detection, tracking, front
  wheel, line crossing), never from when a number happened to be read. When order cannot be established, say so and show the
  uncertainty; never invent an order.
- **Capture timestamps are the record.** Every frame is stamped when it is captured; that stamp travels with the frame, the crossing, the evidence and the registration, through queues,
  retrospective reads, offline storage and sync. The registration time is the crossing time derived from capture stamps, never the time OCR finished or the server received it
  (server receive time is stored separately). Tested in Track A (`tests/order.test.ts`).
- **Future unattended single-camera races:** the module must not assume a judge is present. Requirements for that mode (later):
  mandatory evidence, review queue for uncertain items, conservative auto-registration, clear incident log.

## 5. Audio feedback (Track B, optional, engine-independent)

- **Short beep on each validated rider crossing** (a registration the pipeline accepts).
- **Optional distinct sound for an uncertain recognition** (a crossing seen but number not confirmed).
- **Optional alert for camera failure or disconnection** (distinct from the other two; repeats at a low rate until acknowledged or recovered).
- **No repeated sound for duplicate detections:** one sound per registration. Repeat sightings of the same passage, repeats
  within the duplicate window and re-sent queue items are silent.
- **Per camera:** enable/disable and volume control, stored on the device.
- **Works offline:** sounds are generated locally (Web Audio oscillator tones); no network, no audio files fetched.
- **Browser audio activation:** browsers block audio until a user gesture. Camera setup includes an explicit "Enable sound" step
  (and a test beep) whose tap unlocks the audio context; the state (locked/ready) is shown, and a lost context (tab backgrounded,
  device locked) is re-resumed on the next gesture with a visible warning, never silently.
- **Never blocks or delays recognition:** sounds are fired from the UI side after the registration decision, scheduled
  asynchronously, with no work on the recognition worker or the frame path. A failing audio device must not affect recognition.
- **HYBRID:** the camera's feedback plays when the camera validates the crossing **even if a judge registered the rider first**
  (the judge's registration wins; the camera still confirms audibly, so the judge side sees that the camera agrees, or the
  absence of the beep shows it missed).
- Optional and independent of the OCR engine: it listens to registration events only, so changing the engine or strategy
  changes nothing about it.

## 6. Architecture (Track B constraints, apply to Track A too)

- **Isolated, removable plugin.** Removing it (folder, entitlement, one registration point) restores the app exactly.
- **No duplicated race business logic** (laps, ranking, finishing, roles, sync): VISION only feeds proposals into the engine.
- **No mandatory external AI server.** Recognition runs on the phone. Any server or cloud model is optional, off by default,
  and never receives video or personal data without explicit approval.
- **Disabled by default.** Off in new and existing accounts until a platform admin enables it.
- **No impact on existing customers:** no change in behaviour, bundle size (lazy loaded), permissions or data of races without VISION.
- **Terms of Use and Privacy update (required before any customer use):** camera capture of participants, number plates as personal
  data, evidence retention and deletion, who sees evidence, processing on device, optional cloud processing, spectator and
  bystander capture, consent and signage obligations of the organiser. Goes through the existing legal acceptance flow
  (TASK-033; never changed or switched on without the owner's approval).

### Licences, data and dependencies (applies to both tracks)

- Commercial use must be verified for every model, library and dataset before it ships or is trained on; the register is `PLATE-DETECTOR-PLAN.md` section 5 (updated on every addition, B-17). Not usable
  today: Ultralytics YOLO (AGPL), YOLOv7 (GPL), the non-commercial race-number sample; not cleared: RBNR, TGCRBNW, the Roboflow marathon set.
- Evaluation data is **separate from training**, fingerprinted and checked by tool (`training/plate/split_guard.py`); real footage and crops are never committed or uploaded without approval.
- Comparisons must be fair: equal detector pixels and compute, same frames, same recogniser, same scorer (single-pass 3072 control against tiles).

## 7. Track A — research and benchmarking (current, TASK-034)

Scope stays as documented in `README.md`, `STRATEGIES.md`, `PHONE-TEST.md`, `results/RESEARCH-REPORT.md`: recognition models,
strategies A to F, real-footage benchmark, crossing order, annotated frames, Android lab. Done since: Strategy F QA, per-rider failure analysis, start-list context rules, perspective experiment, higher-resolution single-pass control (`results/FOLLOWUP-STRATEGY-F.md`),
plate-detector plan with licence register and split guard (`PLATE-DETECTOR-PLAN.md`), external GPT/Gemini benchmark prepared (dry run only, upload awaits approval).
Open: the benchmark upload, a plate detector (needs licence-cleared data), phone measurements.
Exit gate for Track B: owner review of the research report, physical phone results and a decision on engine and strategy.

## 8. Backlog (Track B, all PENDING until approved)

| ID | Item | Depends on |
| --- | --- | --- |
| B-01 | Entitlement `vision` and `visionMaxCameras` in the catalog, default OFF; admin screen row; audit | Admin module |
| B-02 | Server enforcement: module check on every VISION route and socket, camera count check at registration | B-01 |
| B-03 | Race settings: mode (COMMISSAIRE ONLY / CAMERA ONLY / HYBRID), evidence and retention settings, manager permission | B-01 |
| B-04 | Camera registry: device ID, automatic name, optional position, editable name | B-02 |
| B-05 | Heartbeat and health model, green/amber/red, thresholds, race manager view | B-04 |
| B-06 | Registration proposal API into the existing engine; HYBRID first-valid-wins; confirmation/conflict records | B-03 |
| B-07 | Source indicator in Live, Results and rider history | B-06 |
| B-08 | Offline queue on the phone, reconnection and ordered sync, original timestamps | B-06 |
| B-09 | Evidence capture, local storage, retention and deletion | B-03 |
| B-10 | Automatic start/stop by race state; overlapping-wave attribution | B-04 |
| B-11 | Judge versus camera accuracy report | B-06 |
| B-12 | Audio feedback module (section 5) with per-camera settings | B-04 |
| B-13 | Crossing-order contract: order from crossing time, uncertainty reported | Track A crossing results |
| B-14 | Unattended single-camera mode (review queue, conservative registration) | B-09, B-13 |
| B-15 | Terms of Use and Privacy requirements and acceptance | TASK-033 |
| B-17 | Licence register for models, libraries and datasets kept current; commercial-use verdict before any addition | Track A |
| B-18 | Timestamp contract: capture stamp preserved end to end (queue, offline, sync), receive time stored separately, test across the offline path | B-08, B-13 |
| B-16 | Removal test: delete the plugin and entitlement, regression unchanged | all |

## 9. Earlier requirements (preserved)

- Phase 1 POC: Android Chrome live camera, portrait and landscape, fixed 80% x 30% zone with reference line, optional zoom, local OCR
  in Web Workers (PaddleOCR and alternatives evaluated), several numbers at once, 2 to 4 digits, temporal tracking and duplicate
  prevention, local evidence frames, wake lock; show last BIB, confidence, FPS, history, errors.
- Test harness: images, video files, live camera, expected manifests, precision/recall, latency, duplicates; plates from
  front-left, front-right, rear-left, rear-right.
- Constraints: disposable plugin, no separate application, no AI server or cloud video, no mandatory calibration, no
  unnecessary core change, hidden from unauthorised users, lazy dependencies, manual and voice input unchanged.
- Research requirements: Baseline A preserved; strategies B to F selectable and comparable on the same dataset; separate capture
  from OCR; keep original timestamps; bounded queues; numeric-only model benchmarked beside all engines (separate train/val/test,
  speed and accuracy measured separately, synthetic success is not real readiness); real footage never committed, anonymised,
  separate from training; crossing order and timing reported with uncertainty; OCR completion order never decides position.
- Standing rules: no COMMISSAIRE CORE integration, no merge, no deploy, no cloud video or personal data upload without explicit
  approval, evaluation data never used for training.

## 10. Field-trial BETA additions (2026-12-17; plan: `BETA-PLAN.md`)

- **Integrated, feature-gated BETA** (not the isolated harness only). Trial mode: COMMISSAIRE ONLY with cameras in **shadow mode**: observations are stored apart from official data and never alter results. Admin: reuse Admin Management, owner-only at first, off for everyone else, camera licence limits prepared.
- **Race context:** actual start list and race state; follow starts, stops and overlapping waves.
- **Cameras:** independent front and rear phones, automatic names and IDs, editable positions, heartbeat, processing health, green/amber/red; offline operation and sync.
- **Two models or strategies per camera** on identical captured frames, results separate per camera and model; capture is never slowed for the second model; deferred processing from locally stored frames when the phone is overloaded.
- **Camera UX:** blue rider box, yellow plate box, green validated, recognised BIB above the rider, adjustable black-and-white line, live registration list, optional beep, camera source indicators, evidence images.
- **Evidence for every detected crossing**: SUPERSEDED by section 11 (simplified, local-first, on demand).
- **Strategy G (front and rear):** front cameras detect early, read during approach and track to the line; rear cameras detect riders at or near the line, keep the original crossing timestamp, keep tracking and reading after the line and join the number to the crossing afterwards. All cameras: recognition before, during and after the line, rolling buffer, crossing evidence and best number picture, independent of any other camera, no assumption that the approach is visible. A late number never changes the crossing timestamp. Front and rear accuracy evaluated separately and combined.
- **Field-trial reports:** judges against cameras against models, front against rear, combined coverage against single cameras, comparison with imported official RFID results when available; missed riders, wrong numbers, duplicates, crossing order and time accuracy; detailed export; original timestamps independent of OCR time.
- **Safety:** reuse race services and rules, modular and removable, experimental observations isolated from official registrations, no mandatory external AI server, real rider information and evidence protected, research harness preserved.
- Not for the trial: CAMERA ONLY and HYBRID modes (built behind the gate after the trial).

## 11. Evidence storage: local-first, on demand (owner, 2026-12-17; replaces every earlier upload design)

- **One compressed crossing photo per passage**, kept on the designated **front evidence camera** phone. No separate images per model or for the number.
- Each photo is tied to **race ID, crossing ID, BIB (once validated) and the original timestamp**; a late number fills the record and never changes the time.
- **Local retention 7 days by default, configurable**; item and size limits with automatic cleanup (oldest first); IndexedDB. Storage-full or camera-unavailable never blocks race processing (best effort, errors logged only).
- **No automatic upload. No permanent server-side image storage.** No image server, microservice or mandatory cloud.
- **On demand:** an authorised judge clicks the confidence icon and asks for that crossing's photo; it is sent through the existing communication channel as a **temporary transfer** (not stored on the server). Camera offline, or photo cleaned up: show "Evidence currently unavailable".
- Race-level permission is checked on every request; never in public results, spectator pages or TV Board; never preloaded into LIVE results.
- Evidence operations never interfere with detection, registration or sync.
- Built in the plugin: single photo, 7-day default, limits and cleanup, `getCrossingPhoto(id)` for on-demand retrieval, local ZIP export on the phone. **Not built:** the request/transfer channel, permission checks, Evidence Viewer (zoom, download, pending/unavailable states), admin switch (needs the server, S3+).

## 12. Multi-dimensional confidence (owner, 2026-12-17)

- Three independent dimensions, **BIB, CROSSING, POSITION**, each HIGH / MEDIUM / LOW / UNKNOWN (display adds VERY HIGH when a judge or two independent cameras confirm). A rider can be HIGH, HIGH and LOW.
- Evidence combined: independent cameras, judge registrations, models, distinct pictures, continuous tracking, front-wheel crossing, proximity, occlusion and time separation. **Repeated OCR of one picture is one piece of evidence.** Independent of the OCR engine. Rules configurable and validated (`confidence/engine.ts`, `validateRules`); defaults are **starting values, not yet validated on real race data**.
- Policy (`decide`): intermediate laps count every confirmed crossing whatever the order; final finish flags uncertain order (and number) for the judge. **Never** counts an unconfirmed crossing and **never** assigns DNF.
- All source observations, reasons, timestamps and photo links are kept; judges can review and correct. Confidence statistics (per level, and how often each level was right: `calibrate`) go into the post-race comparison reports.
- UI: compact Harvey-ball icon (empty = unknown, quarter low, half medium, three-quarter high, full very high) beside the BIB and beside the position, no new columns; shape plus text label, works in light and dark; only in the authorised VISION judging interface. Click opens the explanation, crossing confidence, cameras, judge confirmations and the evidence viewer.
- Built in the plugin: engine, policy, calibration, icon SVG, 16 tests. **Not built:** judging-interface integration, the viewer, report integration, validation on real data.

# VISION COLLECT — design

A private collector of race pictures, each associated with the crossings **judges** recorded, for training AI models later
and elsewhere. It does not recognise anything, register anything or train anything. The future context-aware
identification it prepares data for: `VISION-FUTURE-ARCHITECTURE.md`.

## 1. Shape

```
phone on a tripod                          API server
plugins/vision-collect                     server/src/collect
  camera → rolling buffer (IndexedDB)
  GET  .../collect/feed?after=seq   ◄────  SELECT from race_events (read only)
  keeps the frames around each crossing
  PUT  .../collect/frames/:id       ────►  files in VISION_COLLECT_DIR
  POST .../collect/observations     ────►  annotation files (label re-read from race_events)
private page /vision-collect        ────►  summary, export (.tar), delete
```

## 2. Decisions

| # | Decision | Why |
|---|---|---|
| D1 | Separate module beside the VISION beta, not a mode of it. Own switch `VISION_COLLECT_ENABLED`, independent of `VISION_ENABLED`. | Usable while recognition is immature; no models to load. |
| D2 | App code in `plugins/vision-collect`, found by `import.meta.glob` (`src/app/plugins/`). | Deleting the folder removes it; the next input source is another folder. |
| D3 | Server code in `server/src/collect` (not inside the plugin folder). | The API has its own dependencies and release checks (`pack-release.sh` verifies `server/`). |
| D4 | **No database migration.** Pictures and annotations are files; the database is only read. | Nothing to roll back; a dataset is a folder that can be copied, exported or deleted. Images never enter the database. |
| D5 | A read-only **polled** feed by race sequence number (every 3 s), not a socket subscription. | A late, offline or out-of-order judge event gets a new sequence number but keeps its original time, so nothing is missed. 4 phones ≈ 1.3 requests/s. |
| D6 | Only `applied` `AddLap` / `RiderFinished` events count; camera-sourced laps are excluded; `RiderFinished` (pressed in the rider window, not at the line) is never a clean label. | Refused duplicates never trigger collection; camera laps are not judge labels. |
| D7 | The server takes each label from `race_events` itself; the phone only says which frames belong to which event. | A phone cannot invent a label; the original label is kept and the current one derived at export. |
| D8 | All times on the **server clock**. Judge times are already `deviceTime + clockOffset`; each phone measures its own offset from feed replies (shortest round trip of the last 12) and records offset and round trip. | Cameras and judges line up; later tools can correct. |
| D9 | Pruning is relative to the **last successfully read feed**, not to "now". | While offline nothing newer is discarded (bounded by the storage limit; every eviction is recorded). |
| D10 | IndexedDB (own database `commissaireCollect`), not OPFS. | Bytes and metadata in one store, works on every supported phone browser; the race database is never touched. Only one picture is in memory at a time. |
| D11 | Single JPEG stills; no video encoding, no inference. | Minimal battery, heat and load. |
| D12 | Export is a streamed tar. | No new dependency, no zip size limits, `tarfile` reads it. |

## 3. Permissions

Every request, on the server: signed in → member of the race (race routes) → `VISION_COLLECT_ENABLED` → platform
administrator → **verified Google identity** whose email is in `VISION_COLLECT_USERS` (default the owner). Anything else
is `404`. The app only hides the entry. Export links are signed, expire after 10 minutes and re-check the user.
Each phone signs in separately (its own session) and has its own camera id; at most `VISION_COLLECT_MAX_CAMERAS` (4) are
connected to a race at once (a camera counts for 60 s after its last heartbeat).

## 4. Phone behaviour

- **GO** once. Capture runs while any wave of the race is running (plus a short tail), stops between waves and when every
  wave is finished; several waves at once need nothing. Nothing is stored before GO or before a start.
- Offline on race day after a scheduled start time, it captures even though it could not hear the start.
- A reload resumes by itself. Screen wake lock while collecting; Back and Close ask first.
- **The page must stay in front with the screen on.** A locked phone or another app suspends the browser: nothing is
  captured. The interval is recorded as a gap. This is a browser limit, not something the app can overcome.
- Upload: one request at a time, limited to the set speed while racing (and pausing a few seconds after a crossing),
  unlimited otherwise. A local picture is deleted only after the server confirmed the same checksum.
- One collector per phone (Web Lock).
- **Storage trouble:** the newest 30 s are never evicted; low phone storage gives back only what is missing; a picture that
  cannot be written, or a full phone, shows ERROR. A closed database connection is reopened. Requests time out (20 s,
  60 s for uploads).
- "Expected" pictures are counted from elapsed time, so a slow or suspended phone shows as missing pictures.
- **Stop** ends capture, not the bookkeeping: crossings judged between GO and Stop that are read later (after an outage)
  still get their pictures, as long as the page is opened again or left open.
- What the server refuses stays on the phone, is counted on screen and can be retried; it does not hold up the rest.
  A server refusal of the camera itself is retried every minute. A stalled camera stream is restarted by itself.
- Deleting a dataset leaves a note in `VISION_COLLECT_DIR/.deleted/`: phones cannot bring older pictures back and drop theirs.

## 5. Known limits

- A judge who is **offline longer than the rolling buffer** delivers a crossing after its pictures are gone. The camera
  cannot know this in advance. The crossing is recorded as missed ("expired") and shown in the dataset page. Raise the
  buffer (up to 15 min) where judge coverage is poor.
- A crossing before this camera's GO is ignored.
- The app has **no START LOOP concept**: a start-loop passage is whatever the judge recorded, and lap numbers follow the
  recorded passages. Decide in training how to treat lap 1.
- Lap corrections (`LapCountCorrection`) do not rewrite collected lap numbers.
- Judges' "No Bib" taps that are never resolved create no event, so no pictures.
- Candidate bibs are by time, not by what is visible: several riders in a picture are all candidates, riders not
  recorded by a judge are absent. Nothing here is verified ground truth.
- The window around a crossing is **time**: every picture from 5 s before to 2.5 s after the judge's **tap** (settings:
  2.5 / 5 / 8 s and 1.5 / 2.5 / 5 s). A tap later than 5 s after the rider passed still misses the rider. Windows that
  overlap refer to the same stored pictures; none is kept or uploaded twice.
- With very many stored pictures the dataset page and export read every metadata file and may be slow.
- A phone still collecting recreates an empty folder for a dataset deleted meanwhile (no old pictures return).
- One API process is assumed (the camera limit and size counter are in that process).

## 6. Removal

Set `VISION_COLLECT_ENABLED` off. To remove the code: delete `plugins/vision-collect`, `server/src/collect`,
`src/shared/collect`, their two lines in `server/src/app.ts`, one in `server/src/server.ts`, the env entries and the tests.

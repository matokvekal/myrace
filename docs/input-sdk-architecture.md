# COMMISSAIRE Open Plugin Architecture and Input SDK (PROPOSAL)

Backlog: TASK-009. Recorded 2026-12-05. **Nothing here is built.** No engine, schema or UI change comes with this
document, and the UI redesign (TASK-008) does not depend on it.

## 1. Goal
The race engine does not care where a rider registration came from. Manual taps, the keypad, voice, camera, RFID,
timing chips, Garmin/GPS and third-party systems all become **input adapters** that report what they saw. The engine
stays the only authority on race logic.

## 2. Today (starting point)
- `useLapRecording.recordLap(rider, source, atTime)` is the one local entry point; `source` is `click`, `keypad` or
  `voice`. Joker resolution calls the same function with the captured time.
- Rules sit around that call (finished rider, ignored wave, minimum lap interval, duplicate tap, permissions).
- Shared races send Actions (`src/shared/race/actions.ts` envelope: action id, device id) validated again by the
  server's shared engine; offline Actions wait in the outbox.

So voice and keypad are already adapters in all but name, but they live inside the app and call it directly.

## 3. Proposed layers
```
adapter (manual | voice | camera | RFID | chip | GPS | third party)
  -> RiderInputEvent (versioned, no race logic)
  -> Input gateway: schema check, permission, rider resolution, deduplication, review queue
  -> existing recordLap / Action path
  -> race engine (local, then server)
```

## 4. Rider input event, version 1 (draft)
| Field | Meaning |
|---|---|
| `schemaVersion` | `1`; unknown major versions are refused |
| `eventId` | Unique per observation; resending the same id changes nothing |
| `adapterId`, `adapterVersion` | Which plugin |
| `deviceId` | Which physical reader, camera or watch |
| `observedAt` | When the rider was seen, not when the event arrived |
| `clock` | How `observedAt` was synchronised and its estimated error |
| `identifier` | `{ type: "bib" \| "rfidTag" \| "chip" \| "riderUuid", value }` |
| `kind` | `crossing` (others, such as position samples, need their own design) |
| `confidence` | 0 to 1, for voice and camera |
| `sequence` | Per device, to detect lost events |

Adapters never send lap numbers, positions, times of laps or statuses. The engine derives them.

## 5. Shared validation and deduplication
- One gateway for all adapters; the engine's own rules (minimum lap, finished, wave, permissions) are not copied
  into plugins.
- Same `eventId`: ignored. Same rider from several sources within a merge window: **one** crossing. The rule that
  picks the time (for example a chip over a manual tap) is a race-rules decision to be taken and tested explicitly.
- Unknown identifier or low confidence: goes to a review queue (the Joker idea: keep the time, resolve the rider
  later). Never guess, never drop silently.
- Every recorded lap keeps its source and device, and stays undoable and auditable.

## 6. Offline first
The gateway runs on the device with no network. Events are stored durably before they are acknowledged to the reader,
and replayed after a reload without creating duplicates. Server sync is unchanged.

## 7. Devices and health
Registry per race: device id, name, type, adapter, who paired it. States: connected, degraded, disconnected, with last
event time, clock drift, battery where known, and gaps in `sequence`. The LIVE screen only reserves a compact place for
these indicators (`data-live-slot="devices"` and `"vision"`); it does not know about plugins.

## 8. Permissions and isolation
- A plugin declares what it needs (camera, microphone, Bluetooth, serial, network); the organiser grants it per race.
- Plugins run isolated (worker or sandboxed frame in the app; separate process or authenticated API for hardware
  bridges) and communicate only by messages.
- **No access to IndexedDB, stores, the server database or session tokens.** They emit events and receive only the
  minimum start-list data needed (identifier to rider reference), never contacts or other personal data.
- Revocable at any time; rate limited; rejected events are logged.

## 9. SDK (later, open source)
Event schema and TypeScript types, adapter lifecycle (`connect`, `disconnect`, `health`), a simulator, a conformance
test kit and a sample adapter. Licence, signing/review of third-party plugins and the compatibility policy are open.

### 9a. What exists in the app today (release 1.2.1-rc.26)

LIVE has one entry point for input sources: the plug button, "Input plugins" (`heat/[heatId]/InputPlugins.tsx`). It
lists only what really works on the device: Audio / Microphone, the existing voice input. Vision, RFID, chip timing,
Garmin / GPS and external APIs are not listed until they exist. The plug shows off / active / connection problem. This
is a menu, **not** the plugin architecture below: no interface, event schema or engine change was made for it.

## 10. Suggested order, each step needing approval
1. Agree the event schema and the merge/priority rules.
2. Put the existing manual and voice inputs behind the gateway with no behaviour change, proven by regression tests.
3. Durable event log and review queue.
4. First external adapter against the simulator, then real hardware.
5. Publish the SDK.

## 11. Open questions
Merge window and source priority; clock synchronisation accuracy required for results; which data counts as official
when sources disagree; privacy and retention for camera, voice and GPS data; Garmin/GPS licensing; browser limits on
Bluetooth/serial (a native bridge may be needed).

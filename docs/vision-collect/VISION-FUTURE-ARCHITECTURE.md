# Future VISION: context-aware rider identification

**Design only.** Nothing here is implemented in VISION COLLECT: no identity fusion, no tracking, no model training.
It records what the future system is meant to do and what today's dataset already keeps for it.

## Principles

1. **OCR alone is never enough.** A read that resembles an eligible bib is evidence, not an identification. When the
   evidence does not agree, the answer is "unknown", and a judge decides.
2. **Three layers that never mix:** raw observations (what a camera saw), inferred identities (what software concluded,
   with its confidence and model version), verified labels (what a person confirmed). Judge crossings are a fourth input:
   candidate labels with a time, not proof that a rider is visible.
3. **No facial recognition.** No face detection for identity, no face features, no face in a rider signature. Appearance
   means clothing, helmet, bicycle, shoes and equipment. Blurring faces before training is recommended.
4. **The race engine stays the only source of truth.** Identification may propose a passage through the same rules as
   any other source; it never rewrites laps or results.
5. **Signatures live for one race** and are deleted with its dataset; no identity is carried between events.

## Intended pipeline (later)

```
frames ─► detection ─► tracking per camera (before the line) ─► per-track evidence: plate reads, appearance
                                                                        │
race context: eligible bibs per wave, lap count, minimum lap time, ─────┤
crossing history                                                        ▼
                                  fusion over cameras, frames and laps ─► identity, crossing time, position
                                                                          each with its OWN confidence
```

| Capability | What it uses | What COLLECT keeps today |
|---|---|---|
| 1. Race context and valid bibs | who can be crossing now | `race/context.json`: bibs, category, wave, lap target, start/finish times, status |
| 2. Lap history, minimum interval | a rider cannot cross again too soon | `race/crossing-history.jsonl` (every judged passage, captured or not), `minLapSeconds` |
| 3. Tracking before the line | consecutive frames | full frames around each crossing, `frameSeq`, `intervalMs`, capture settings |
| 4. Visual signatures | clothing, helmet, bike, shoes | uncropped full frames; `riderKey` links the same rider across laps |
| 5. Multi-camera fusion | one passage seen twice | common server clock, per-frame offset and round trip, camera position |
| 6. Consistency across frames and laps | same rider, same look, plausible lap | `riderKey`, `lapNumber`, `capturedAt` |
| 7. Group crossings | several riders, their order | each frame stored once with all its crossings and offsets |
| 8. Separate confidences | identity ≠ crossing ≠ position | judge labels carry no confidence; inferred layers add all three |

## Reserved in the dataset

Later tools add files beside the collected ones and never edit them:

```
<cameraId>/inferences/<tool>-<version>/…   tracks, boxes, reads, identity/crossing/position confidence
<cameraId>/verified/…                      human boxes and identities (annotationStatus VERIFIED)
<cameraId>/calibration.json                finish line and view geometry, annotated from the pictures
```

`metadata.json` → `layers` names which are present. Adding these needs no change to schema version 1.

## Limits of what is being collected

- **4 frames per second by default**: a rider at 30 km/h moves about 2 m between frames. The default window (10 frames before,
  5 after) now spans 2.5 s + 1.25 s; for a tracking set choose 20 before and 10 after (more storage and upload).
- Frames exist only around **judged** crossings. Riders no judge recorded have no pictures of their own.
- 1280 px may be too small for shoes or small equipment at a distance; try 1920 px in the rehearsal.
- The finish line's position in the picture and lens details are not recorded; annotate them per camera later.

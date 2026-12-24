# VISION COLLECT — dataset format, schema version 1

Types: `src/shared/collect/dataset.ts`. Times are **milliseconds since the Unix epoch on the server clock**.

## Export (`.tar`)

```
VISION_DATASET/<raceId>/
  metadata.json                     schema, race name/date, label status counts, cameras and their stats
  race/context.json                 eligible riders (bib, category, wave, status; no names), lap targets, minLapSeconds
  race/crossing-history.jsonl       every judged crossing, captured or not
  <cameraId>/
    camera.json                     name, position, stats, first/last seen
    frames/<frameId>.jpg            each picture once, however many crossings use it
    annotations/
      observations.jsonl            one line per (crossing, frame)
      crossings.jsonl               one line per crossing, including crossings with no pictures
      frames.jsonl                  one line per picture with all its candidate labels
      gaps.jsonl                    capture intervals that are missing
```

## observations.jsonl

| Field | Meaning |
|---|---|
| `schemaVersion`, `raceId`, `waveId`, `lapNumber` | wave = wave number; lap = passages of this rider recorded before, plus one |
| `crossingId` | the judge's original event id |
| `riderKey` | internal rider id: the same rider across laps and bib corrections; no personal data |
| `frameSeq`, `intervalMs` | capture number of this camera and the capture interval: a jump in `frameSeq` = frames not kept |
| `bib` / `originalBib` | current bib / bib when the pictures were uploaded |
| `originalLapNumber` | lap number at upload |
| `crossingAt` | the judge's original crossing time |
| `judgeId`, `judgeDeviceId` | who recorded it (account id and device id, no names) |
| `estimatedTime`, `judgeClockSuspect` | entered afterwards or by "Finish rider" (not at the line) / the server distrusted the judge's clock |
| `cameraId`, `cameraPosition` | `front-left`, `front-right`, `rear-left`, `rear-right` |
| `frameId`, `file`, `width`, `height`, `sha256` | the picture |
| `capturedAt`, `offsetMs` | capture time; `capturedAt − crossingAt` |
| `cameraClockOffsetMs`, `cameraClockRttMs` | the phone's clock correction and its uncertainty (±rtt/2) |
| `framesMissingBefore/After`, `missingReason` | `expired`, `not_capturing`, `partial` or null |
| `candidateBibs` | bibs of all non-rejected crossings that use this picture |
| `annotationStatus` | see below |
| `uploadStatus` | `stored` (only verified uploads are exported) |

## Annotation status (per crossing, derived at export)

| Status | When |
|---|---|
| `REJECTED` | the judge undid the crossing |
| `CORRECTED` | the rider's bib differs from the one recorded at upload |
| `AMBIGUOUS` | no bib, estimated time, suspect judge clock, or another judged crossing within 1.5 s |
| `AUTO_LABELLED` | none of the above |
| `VERIFIED` | **never set by COMMISSAIRE**; for a later annotation tool |

A label says "a judge recorded this bib at this time", **not** "this rider is visible in this picture". No rider names,
teams or other personal data are exported. The pictures themselves may show people, including minors.

## Loading

```python
import json, pathlib
root = pathlib.Path("VISION_DATASET")
for f in root.glob("*/*/annotations/observations.jsonl"):
    camera = f.parent.parent
    for line in f.read_text(encoding="utf-8").splitlines():
        o = json.loads(line)
        if o["annotationStatus"] == "REJECTED": continue
        image = camera / o["file"]   # o["candidateBibs"], o["offsetMs"], ...
```

Bounding boxes are not produced. Annotate them externally (for YOLO: one `.txt` per image) and set `VERIFIED` there.

## On the server

`VISION_COLLECT_DIR` (production: see `VISION-COLLECT-DEPLOY.md`), one folder per race, then one per camera:

```
<VISION_COLLECT_DIR>/
  .deleted/<raceId>.json          when a dataset was deleted (phones may not bring older data back)
  <raceId>/                       the dataset of one race
    race.json                     schema, race name, date
    <cameraId>/                   one phone
      camera.json                 name, position, user, latest statistics, first/last seen
      frames/<frameId>.jpg        the picture, stored once
      frames/<frameId>.json       capture time, size, checksum; written last, so a .jpg without it is incomplete
      annotations/<crossingId>.json   the judge's crossing and the frames of its window (references)
      gaps/<gapId>.json           capture intervals that are missing
```

A race has exactly one dataset. Deleting it removes the race folder; export streams it as a `.tar` and needs no extra disk.

## Storage and bandwidth

Measured on stills from local race footage in desktop Chromium: about **180 KB** per 1280×720 JPEG at quality 0.8. Not
measured on a phone. 250 ms, window 5 s + 2.5 s:

| | one phone | four phones |
|---|---|---|
| All pictures, per hour (worst case) | 2.6 GB | 10.4 GB |
| 90 minutes of riding, worst case | 3.9 GB | 15.6 GB |
| 4 hours, worst case | 10.4 GB | 41.5 GB |
| 300 s buffer on the phone | 215 MB | |
| One isolated crossing (31 pictures) | 5.6 MB | 22 MB |

The worst case is realistic: with a crossing every 7.5 s or oftener, every picture belongs to some window. The default
server quota is 20 GB and uploads are refused (HTTP 507, pictures stay on the phone) below 2 GB free disk. The quota
counts pictures; the small metadata files come on top. Upload while racing is held to 300 KB/s (setting) against up to
720 KB/s captured, so phones keep uploading after the finish.

Raw data, judge labels, inferred identities and verified labels are separate layers: see `VISION-FUTURE-ARCHITECTURE.md`.

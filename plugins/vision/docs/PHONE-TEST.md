# Test VISION on a smartphone (Android Chrome)

PC and phone on the same Wi-Fi. About 30 minutes. Nothing here touches any race.

## 1. PC (PowerShell)

```
cd E:\DEV2026\commissaire\race-pwa-vision\plugins\vision
npm run assets
$env:VISION_PORT='5190'; npm run harness
```

- This is the VISION worktree, not the main project folder.
- `npm run assets` only downloads what is missing. It makes the certificate once, valid 30 days
  (the current one ends 2027-01-15). If the PC's address changed, delete `.cert` and run it again.
- The harness must print an **https** address: a phone browser gives no camera over http.
- The numbers-only model is not downloaded: `python training/data.py` then `python training/train_digits.py`
  makes it (about 20 minutes on this PC). On this PC it is already there.

**Windows blocks the phone by default here:** the Wi-Fi is set to "Public". For the test, either set it to
Private (Settings > Network & Internet > Wi-Fi > the network > Private), or allow Node.js in Windows Defender
Firewall for public networks. Put it back afterwards. The harness serves this plugin folder except `footage/`, `datasets/` and `reports/` (denied), but while it
runs anyone on the same network can open it, so stop it (Ctrl+C) when you finish.

## 2. Phone

1. Chrome: `https://<PC Wi-Fi address>:5190/` (the "Network" address Vite prints; 192.168.10.21 on 2026-12-17).
2. The certificate is self-made: **Advanced > Proceed**.
3. **Camera**, then allow. The status must say `Screen wake lock held`. The first load fetches about 20 MB.

## 3. Monitor experiment

The clip and its list of riders are made on the PC by `node tests/bench.mjs` (already there on this PC):
`plugins\vision\reports\bench\crossings.webm` and `crossings.manifest.json`. It shows eight drawn riders:
9 27 148 1305 61 502 73 2048. Your own race videos (the footage folder) can be played the same way.

1. Copy `crossings.manifest.json` to the phone (mail or cable).
2. Phone on a stand, landscape, the monitor's plates passing inside the green rectangle. Flicker or bands on the
   screen: change the distance or lower the monitor's brightness.
3. Type the clip's numbers in **Start list bibs**. Load the manifest with **Expected**.
4. Press **Camera**, play the clip **once**, press **Stop**, wait for "Done" (queued frames are read first).
5. **Export report**. The file is in the phone's Downloads, named `vision-report-<strategy>-<time>.json`.

A camera run shares no clock with the film, so passages are matched **by number only**: the report says
`"matchedBy": "number only"`. It measures what was read, not when. Playing the clip twice makes every rider of
the second round look like a duplicate.

## Test matrix (about 12 runs, each: Camera, play the clip once, Stop, wait for "Done", Export report)

All switches are on the harness top bar and take effect on the next Camera press. Change one thing per run; write
the run number in the file name or your notes. Defaults: det 1536, wasm, 3 reads.

| run | strategy | models | det | backend | what it tells you |
|---|---|---|---|---|---|
| 1 | Baseline A | v6 tiny | 1536 | wasm | the original design on your phone |
| 2 | A latest | v6 tiny | 1536 | wasm | reference run |
| 3 | A latest | v6 tiny | 960 | wasm | cheaper detection |
| 4 | B burst | v6 tiny | 960 | wasm | recall of a short burst |
| 5 | C rolling | v6 tiny | 960 | wasm | recall with delayed reading (watch heat and delay) |
| 6 | D tracks | v6 tiny | 960 | wasm | one best frame per rider |
| 7 | C rolling | v5 mobile | 960 | wasm | best reader on the real footage, slowest |
| 8 | C rolling | Dedicated numeric | 960 | wasm | fastest reader; weakest on real plates so far |
| 9 | best of 4 to 8 | best | 960 | webgpu / auto | does the GPU help on this phone |
| 10 | best | best | 1536 | best | resolution |
| 11 | best | best | best | best | confirm: quick |
| 12 | best | best | best | best | numeric only (charset) |
| 13 | A latest, then C rolling | v5 mobile | 960 | wasm | plates: **F tiles** (two views per frame, about 2x the work): does it read more, and can the phone afford it |
| 14 | C rolling | v5 mobile | 960 | wasm | plates: **F tiles + tilt** (six views): tilted handlebar plates, expect a large delay |

Use the PC runs in `RESEARCH-REPORT.md` as the expectation: on real footage the rolling buffer found about 60% more
than the latest frame when OCR was slow, and cost 4 to 40 s of decision delay.

## What to compare, one change at a time

Start from the defaults (strategy "A: latest frame only", det 1536, wasm, v6 tiny, 3 reads).

| Setting | Try | Why |
|---|---|---|
| det | 960, then 1536 | on the PC 960 was about 2.5 times faster to detect and, on the synthetic scenes only, found more riders (not so on real footage) |
| strategy | Baseline A, A, B, C, D | the point of the test: which finds most riders on your phone |
| models | v6 tiny, v5 mobile, Dedicated numeric | reading accuracy and speed |
| backend | wasm, then auto | auto uses WebGPU if it answers, else falls back and says so |
| plates | standard, F tiles, F tiles + tilt | Strategy F plate localisation (experimental); applies to strategies A, B, C, not D |
| confirm | 3 reads, then quick | registers sooner, with more risk |
| zoom / orientation | camera zoom, portrait | digital zoom adds no detail; portrait costs about 3x more per frame |

## Please send back

- Every exported report (each contains the settings, the phone's browser string, timings, what was read, what
  was registered, missed and duplicated, and any processing errors).
- Phone model, and whether it became hot or slowed after 10 minutes.
- Anything odd you saw that a file cannot show (camera refocusing, screen turning off, app switching).

Pictures of each passage stay on the phone only (**Delete evidence frames** removes them).

## Overlay, line, registration list and evidence (added 2026-12-17)

New on the harness page (reload it once; the old controls are unchanged):

1. **Riders** select: `detector: nano` (default) finds riders and bicycles on the whole picture in its own worker; `off` gives the old number-reading-only behaviour (use it for timing benchmarks).
2. **Debug overlay** switch: blue = rider (bicycle plus rider), yellow = number plate read, green = number validated; the number is shown above the rider (`?123` = read but not yet validated, `#7` = no number yet, a tick = crossed). Off hides boxes, labels and the stats line; the black-and-white line stays.
3. **Line:** drag the two white handles; `Line |` / `Line —` presets; **Flip direction** swaps the side riders come from (the white arrow points where they go). The line is remembered on the phone.
4. **Registrations** list under the picture: newest crossing first, `#` = crossing order by time, `crossed at` with uncertainty, the two dots show *number validated* and *crossed the line*. REGISTERED = both; CROSSED · no BIB = crossed, number not (yet) read; BIB read · not crossed = recognised, still before the line. Order comes only from crossing times, never from when OCR finished.
5. **Beep:** tick *Beep*, tap **Test beep** once (browsers keep sound locked until a tap), set the volume. One short tone per newly registered rider; none for repeats.
6. **Camera** name, role (front or rear, Strategy G) and position: type once; the phone keeps them. The unique id is shown beside them.
7. **Crossing evidence:** every detected crossing is photographed and kept on the phone (also when no number was read). Limits (photos, MB, days) are editable; **Export evidence (ZIP)** gives a manifest and pictures; **Delete crossing evidence** clears them. Nothing is uploaded. The ZIP contains real rider photographs: keep it private.
8. The top-left box on the picture shows detector FPS, inference and latency, skipped frames, OCR FPS and latency, and pending frames.

Please note in your report: phone model, the rider detector choice, whether the line crossings matched what you saw, and whether the beep and list agreed with the riders who really crossed.

## Testing VISION inside the real app (private beta, added 2026-12-18)

This is the integrated flow: the CAMERA button on LIVE, the race-menu VISION entry, HYBRID registration. Nothing below has been run on a physical phone yet; it was verified in desktop Chromium with a fake camera (see `docs/results/real-footage.md` for what real footage showed).

1. On the PC, in `server/`: `npm run vision:stack`. It starts its own PostgreSQL (port 55441, git-ignored data), the API (`VISION_ENABLED=1`) and the app over HTTPS. It prints **App (phone)** with the PC's Wi-Fi address (override with `VISION_LAN_IP=<address>`). Phone and PC must be on the same Wi-Fi; allow the ports 3443 in the Windows firewall for private networks.
2. Phone browser: open that address. The certificate is self-signed: accept the warning once (camera access needs HTTPS).
3. Sign in as the owner account. The password is in `server/.pgdata/vision-beta/login.txt` on the PC. The seeded race "VISION beta test" has riders 3, 5, 7, 12, 21, 120, 122, 1021 (wave 1) and 201 to 206 (wave 2), 5 laps.
4. Race menu, VISION: choose the mode (HYBRID is the default). Start wave 1 (Race, Check-In, GO), open LIVE.
5. Tap the camera icon beside the plug icon. Allow the camera. The rear camera picture appears at once (the models load beside it: a small spinner shows until recognition is ready; the model files are kept on the phone, so later openings do not download them again) and is named CAM1. There is no Start or Stop: the camera follows the race by itself. The status shows READY (before the start: positioning only, nothing is registered, recorded or heard), ACTIVE (the race is on) or FINISHED, or ERROR.
   - Calibrate directly on the picture: tap a quadrant (FRONT/REAR LEFT/RIGHT) for where the camera stands; drag the yellow detection zone (move it, resize it by its corners); drag the black-and-white finish line up or down. The line starts horizontal across 80% of the picture. Everything applies at once and is kept for this camera. While the race is on the controls are locked (the small padlock unlocks them for a minute).
   - The speaker icon on the picture turns the beep on or off (default on): one short beep for each crossing the race accepted.
   - The gear holds only the advanced settings: the models (PP-OCRv5 Mobile default, PP-OCRv6 Tiny), an optional second model and the recognition thresholds.
6. Point at the course or a monitor. Registered crossings add laps to the rider cards (source shown as a camera in the action log). Register the same rider by hand on another device: still one lap.
7. Race menu, VISION: cameras and their health, the comparison report, **Export CSV**, and (owner only) a request for a crossing photo from the camera that holds the evidence role.

Known, measured on the PC (Chromium, fake camera playing a real race clip at 1280 wide, desktop CPU):
- Detector size 960 (old default) cannot see plates at 720p: riders tracked, almost no numbers read. The default is now 1280.
- At 1280 numbers are read, but OCR runs at only about 1.3 to 1.7 frames per second here, so a fast rider is rarely confirmed by 2 or 3 agreeing reads, and no lap was registered from the clip in real time. The lab results used stepped playback, not real time. A phone may be faster or slower: this is the main thing the phone test must measure. If nothing registers, lower "Reads to confirm" (gear, Advanced) to 1 and "Minimum confidence" to 0.8; riders not in the start list are never registered either way.
- Starting the recognition engines can take longer than a minute on a busy device; the first-start limit is now 120 s and the camera retries a failed start up to three times by itself.
- The seeded race now includes the numbers of the real clip (60, 63, 65, 172, 776, 779, 780) next to 3, 5, 7, 12, 21, 120, 122, 1021 (all numbers only, synthetic names).

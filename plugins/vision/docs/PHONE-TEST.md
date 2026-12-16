# Test VISION on a smartphone (Android Chrome)

PC and phone on the same Wi-Fi. Allow about 20 minutes.

## 1. PC

```
cd E:\DEV2026\commissaire\race-pwa-vision\plugins\vision
$env:VISION_PORT='5190'; npm run harness
```

This is the VISION worktree, not the main project folder. It must print an **https** address: the camera does not
open over http. Port 5190 is used because an old harness may still hold 5180.

## 2. Phone

1. Chrome: `https://<PC Wi-Fi address>:5190/` (the address Vite prints under "Network"; 192.168.10.21 on
   2026-12-16).
2. The certificate is self-made: **Advanced > Proceed**.
3. Page does not load: the PC's Wi-Fi is set to "Public" in Windows, which blocks incoming connections. Either set
   that network to Private, or allow Node.js in Windows Firewall for public networks while testing.
4. Press **Camera** and allow access. The status must say `Screen wake lock held`. The first load fetches about
   20 MB from the PC.

## 3. Monitor experiment

1. Get a clip with known numbers on the PC, full screen, not looping:
   `plugins\vision\reports\bench\crossings.webm` (eight synthetic riders: 9 27 148 1305 61 502 73 2048), made by
   `node tests/bench.mjs`; or any cycling race video.
2. Phone on a stand, landscape, plates passing through the green rectangle. If the monitor flickers or shows
   bands, change the distance or lower its brightness.
3. Type the clip's numbers in **Start list bibs**.
4. Press **Camera**, play the clip once, press **Stop**, and wait for "Done" (queued frames are read first).
5. **Export report** and send the file back.
6. Optional: load `crossings.manifest.json` with **Expected** to see precision, recall and duplicates.

## What to compare, one change at a time

| Setting | Try | Why |
|---|---|---|
| strategy | A, B, C, D | the point of the test: which finds most riders on your phone |
| det | 1536, then 960 | 960 is about 3x faster on the PC and missed fewer riders there |
| backend | wasm, then auto | auto uses WebGPU if it answers, else falls back to wasm and says so |
| models | v6 tiny, then v5 mobile | speed against accuracy |
| charset | all, then numeric only | numeric only may invent numbers from lettering |
| confirm | 3 reads, then quick | quick registers sooner, with more risk |
| zoom | camera zoom if offered | digital zoom adds no detail |
| orientation | landscape, then portrait | portrait costs about 3x more per frame (untimed on a phone) |

## Please report

Phone model; the two stats lines; numbers that passed and numbers listed; wrong or repeated numbers; anything
under **Processing errors**; wake lock and heat after 10 minutes; the exported reports.

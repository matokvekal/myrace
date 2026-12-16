# Test VISION on a smartphone (Android Chrome)

PC and phone on the same Wi-Fi.

## 1. PC

```
cd E:\DEV2026\commissaire\race-pwa\plugins\vision
npm run harness
```

It must print an **https** address (the camera does not open over http). If port 5180 is taken, an older harness is
still running: close it, or use `$env:VISION_PORT='5190'; npm run harness` (PowerShell) and use 5190 below.

## 2. Phone

1. Chrome: `https://192.168.10.21:5180/` (the PC's Wi-Fi address; `ipconfig` if it changed).
2. The certificate is self-made: **Advanced > Proceed**.
3. Page does not load: allow Node.js through Windows Firewall on private networks.
4. Press **Camera**, allow access. The status line should say `Screen wake lock held`.
   The first load downloads about 20 MB from the PC.

## 3. Monitor experiment

1. On the PC, open one of these full screen (not looping):
   - `plugins/vision/reports/angles/front-left.webm` (also `front-right`, `rear-left`, `rear-right`): synthetic,
     bibs **9, 27, 148, 1305**. Made by `node tests/angles.mjs`.
   - a cycling race video.
2. Phone on a stand, landscape, the plates passing through the green rectangle. Darken the room a little;
   if the monitor flickers or shows bands, change distance or lower its brightness.
3. Type the clip's bibs in **Start list bibs**.
4. Press **Camera**, then play the clip once, then **Stop** (Stop also decides the plates still being followed).
5. **Export report** and send the file back.
6. Optional: load a manifest (`reports/angles/front-left.manifest.json`, copied to the phone) with **Expected** to
   see precision and recall on the phone.

## What to try, one change at a time

| Setting | Try | Why |
|---|---|---|
| models | v6 tiny, then v5 mobile | speed against accuracy |
| backend | wasm, then webgpu | webgpu may be much faster on a phone, or may not answer at all (it hangs on the PC) |
| det | 1536, then 960 | 960 is faster but misses small numbers |
| reads | 3 (default) | 2 confirms sooner; more risk of a wrong number |
| zoom | camera zoom if offered | digital zoom adds no detail |
| orientation | landscape and portrait | portrait has only been tested in part |

## Please report

Phone model; OCR fps and frame median from the stats line; bibs that passed and bibs listed; wrong numbers;
errors in **Processing errors**; wake lock and heat after 10 minutes; the exported report.

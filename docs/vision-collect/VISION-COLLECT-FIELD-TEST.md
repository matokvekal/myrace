# VISION COLLECT — mobile field-test checklist

A private, non-commercial experiment. Nothing here has been tried on a real phone yet: do the rehearsal before the race.

**Permission first.** These are pictures of identifiable people, possibly minors. Get the organiser's and the riders' (or
parents') agreement and put a notice at the camera point. The app does not check this.

## 0. Before leaving home

- [ ] Server: `VISION_COLLECT_ENABLED=1`, `VISION_COLLECT_DIR` outside the web root, your account is a platform
  administrator with a linked Google sign-in.
- [ ] Server disk: at least 45 GB free for four phones over 4 hours (worst case); set `VISION_COLLECT_QUOTA_MB=45000`
  (default 20000 = 20 GB).
- [ ] Each phone: signed in with your Google account, race opened once, camera allowed.
- [ ] Each phone: auto-lock **Never**, Low Power Mode off, Do Not Disturb on, at least 5 GB free, charger or power bank.
- [ ] Gear icon on each phone (kept on that phone afterwards):

| Setting | Default | Use in the field |
|---|---|---|
| Capture every | 250 ms | 250 ms (500 ms if the phone overheats) |
| Rolling buffer | 5 min | 5 min; 10 min where judges lose signal |
| Frames before / after | 10 / 5 | **20 / 10** (see below) |
| Phone storage limit | 1 GB | **3 GB** |
| Upload speed while racing | 300 KB/s (about 190 KB/s achieved in tests) | **1 MB/s** if judging is not affected |

At 4 pictures of about 180 KB a second, an offline camera fills 1 GB in about 20 minutes and 3 GB in about 70.

Why 20 / 10: the window is counted in pictures around the judge's **tap**. At 250 ms, 10 / 5 covers only 2.5 s before and
1.25 s after. A judge who taps 3 s late gets pictures of an empty line. 20 / 10 covers 5 s before and 2.5 s after.

## 1. Rehearsal (30–45 minutes, at least two phones and one judge phone)

Make a test race with two waves and about ten riders; upload it.

### Basics
- [ ] Open VISION COLLECT (Schedule → Manage, or LIVE → plug), choose the quadrant, press **GO**: "Waiting for the start".
- [ ] Start wave 1: the status becomes COLLECTING and the green dot is on.
- [ ] Walk past, judge taps the bib: within about 10 s crossings and pictures rise and "To upload" returns to 0.
- [ ] Tap the same rider twice quickly, then Undo one lap: the count follows.
- [ ] Judge deliberately taps 1 s, 3 s and 5 s late: check which pictures still show the rider.

### Camera angles (repeat the walk-past / ride-past for each)
- [ ] FRONT LEFT, FRONT RIGHT, REAR LEFT, REAR RIGHT, each labelled correctly in the dataset.
- [ ] Distance 2 m, 4 m, 6 m. Height about 1 m and 2 m. About 30° and 60° to the direction of travel.
- [ ] A bicycle at race speed (30 km/h or more): plate sharp? Try 1920 px if not.
- [ ] Portrait and landscape; sun behind the phone and facing it; shade.

### Overlapping waves
- [ ] Start wave 2 while wave 1 is on course; riders of both cross: every tap gets pictures.
- [ ] Finish wave 1 while wave 2 runs: capture continues.
- [ ] Finish wave 2: capture stops about 15–20 s later.

### Simultaneous crossings
- [ ] Two riders side by side, then a bunch of five or more; judges tap them as fast as they can.
- [ ] Two judges tap different riders at the same moment; then both tap the same rider.
- [ ] In the dataset: riders tapped within 1.5 s of each other are marked AMBIGUOUS, and each has pictures.

### Offline judges
- [ ] Judge in flight mode for 2 minutes, taps 3 riders, reconnects: pictures arrive for all three.
- [ ] Same for 4 minutes (inside the 5 min buffer): still all.
- [ ] Same for 7 minutes (outside): the crossings are listed with **no** pictures, reason "expired". This is expected.

### Offline cameras and interruptions
- [ ] Camera phone in flight mode for 5 minutes while judges tap; reconnect: everything arrives.
- [ ] While still offline, reload the camera page: it resumes, counts unchanged. (Without signal the page itself must be
  able to load: if it cannot, note it and do not reload offline on race day.)
- [ ] Lock the screen for 30 s, take a call, switch apps: capture resumes and the gap is recorded.
- [ ] Two phones on the same position; four phones at once; a fifth is refused.

### Check the result
- [ ] Open `/vision-collect`, export, and **look at the pictures**: is the rider there around `offsetMs` 0, sharp, with a
  readable number?
- [ ] Delete the rehearsal dataset.

## 2. Battery, heat and performance (one phone, 60 minutes, at rehearsal)

Measure with the same settings as race day, first unplugged, then on the power bank.

| Note | Start | 30 min | 60 min |
|---|---|---|---|
| Battery % | | | |
| Phone temperature (cool / warm / hot) | | | |
| Pictures per second (`framesCaptured` ÷ capture seconds; target 4) | | | |
| "To upload" | | | |
| Free storage | | | |

- [ ] Below 3 pictures per second, or hot: use 500 ms, or 960 px.
- [ ] Battery falling faster than the charger supplies: stronger charger, or swap phones between waves.

## 3. Race day

- [ ] Tripod fixed, plate side towards the camera, GO pressed **before** the first start.
- [ ] Glance at each phone between waves: green dot, COLLECTING while riders are out, no ERROR or PAUSED.
- [ ] Never lock the screen or leave the app.
- [ ] After the finish keep every phone open, charging and online until "To upload" shows **0**. At 250 ms this can take
  an hour or more.
- [ ] Export from `/vision-collect` and keep a copy off the server.

## 4. Record for each phone

| Measure | Where |
|---|---|
| Capture rate and gaps | dataset `metadata.json`: `framesCaptured`; `gaps` |
| Crossings without pictures | dataset page; `missingReason` |
| Clock accuracy | `cameraClockRttMs`; film a running stopwatch and compare with `capturedAt` |
| Storage and upload | `localMb`, `uploadedBytes`; dataset size |
| Battery, heat | the table above |

## Success for this trial

Pictures of most judged crossings from at least two positions, riders visible in the frames near the crossing time, all
phones uploaded, and no effect on judging.

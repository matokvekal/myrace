# VISION COLLECT — field trial

Nothing here has been tried on a real phone yet. Do a rehearsal (part A) before the race.

## Before anything: permission

These are pictures of identifiable people, possibly minors, collected for AI training. Before the race, obtain the
organiser's approval and the participants' (or parents') permission as the law and your terms require, and put up a notice
at the camera point. The app does not check this. Without permission, do not press GO. The current Terms and Privacy
Policy do not describe training-data collection; update them (with approval) if they are relied on.

## A. Rehearsal (30 minutes, one or two phones)

1. Deploy and configure (implementation plan). Create a test race with a few riders, upload it to the server.
2. On each phone: sign in with your Google account, open the race, Schedule → Manage (or LIVE → plug) → VISION COLLECT.
3. Allow the camera, tap the quadrant for the position, press **GO**. The status says READY, "Waiting for the start".
4. From another device record the start, walk past the camera and tap the bib. Within about 10 s the crossing and picture
   counts rise; "To upload" returns to 0.
5. Check: one tap twice (no second crossing), Undo (count falls), flight mode for 3 minutes with taps meanwhile (they
   arrive after reconnecting), reload the page (resumes), finish the wave (capture stops).
6. Open `/vision-collect`: the dataset is there. Export it and **open the pictures**: is the rider in the frames around
   `offsetMs` 0, sharp, with a readable plate? Adjust distance, angle, resolution. Then delete the rehearsal dataset.

## B. Phone setup for race day

- Charger or power bank; shade (heat makes phones throttle or close the camera).
- Auto-lock **Never**, Low Power Mode off, Do Not Disturb on, calls forwarded if possible.
- Keep the app in front. Never lock the screen.
- At least 3 GB free. Mobile data available.
- Tripod 2–4 m from the line, plate side towards the camera, sun behind the phone.
- Consider a 3–5 minute rolling buffer if judges may lose signal (gear icon).

## C. During the race

Glance now and then: green dot and COLLECTING while riders are out. ERROR or PAUSED needs attention. "To upload" may grow
during busy phases; it drains between waves and after the finish. **After the finish keep every phone open, charging and
online until "To upload" shows 0** (and the dataset page shows 0 waiting).

## D. Record for each phone

| Measure | Where |
|---|---|
| Capture reliability / missing frames | dataset `metadata.json`: `framesCaptured` / `framesExpected`; gaps |
| Crossings without pictures | dataset page; `missingReason` |
| Clock accuracy | `cameraClockRttMs`; film a running stopwatch and compare with `capturedAt` |
| Storage and upload | stats `localMb`, `uploadedBytes`; dataset size |
| Battery | % at start and end, charging or not (stats `battery`) |
| Heat | warnings, frame drops, shutdowns (by eye) |
| Memory | browser closing the page (gaps "interrupted") |

## Success for this trial

Pictures of most judged crossings from at least two positions, riders visible in the frames near the crossing time, all
phones uploaded, and no effect on judging.

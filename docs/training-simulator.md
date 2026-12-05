# COMMISSAIRE Training Simulator (proposal, TASK-010)

Status: recorded 2026-12-05, **not implemented**. Does not change the LIVE redesign (TASK-008).

## Owner's requirements
Main side menu entry **Open Simulator**. No race creation, rider import or configuration.
- **Full Race Simulation:** a prepared race (riders, categories, several waves) practised end to end: Check-In and
  staging, Start, LIVE, Finish, Results.
- **Quick Practice:** jump straight to a prepared stage: Check-In · Staging and Start · LIVE Cards · LIVE Keypad ·
  Board · Finish · Results · Race TV. Each stage has realistic prepared data.
- Manual and automatic arrivals, speed selection, groups crossing together, pause, resume, reset, restart.
- All registration actions: laps, Joker, LOG, undo, DNF, DSQ, bell, finish, results. All styles, skins, preferences.
- Clearly marked SIMULATOR / TRAINING MODE. Training data fully isolated: never synchronised to the production API,
  not in My Races or official results. Works offline. Exit returns to the normal app.
- Reuse the real screens, business logic and existing simulation code: no second race engine, no copied screens.
- Ready for later simulated Audio, Vision, RFID and plugin events (`input-sdk-architecture.md`).

## What exists today
| Piece | Where | Usable as |
|---|---|---|
| Demo race: 8 categories, 40 riders, 2 waves, wave 1 mid-race | `utils/demoSeed.ts` (`seedDemoRace(force)` resets) | Seed for "LIVE"; other stages need their own snapshots |
| "Try Demo Race" button | `main/useRaceList.ts` | Entry point pattern |
| Local-only guards for the demo uuid | `liveClient.ts`, `Info.tsx`, `race/[id]/page.tsx` | Partial: blocks upload only |
| Race TV simulation (dev builds only) | `share/broadcast/dev/` (`simData`, `Simulator`) | Separate synthetic data, not the app's stores |
| LIVE preview page | `docs/tmp/TMP_live-boot.html` (temporary, never built) | Shows how to boot a prepared state |

There is **no automatic arrival generator** and **no isolation**: the demo race lives in the same database and
preferences as real races and can appear in My Races.

## Proposed minimum changes
1. **Isolation first.** A training session uses its own IndexedDB database and its own localStorage key prefix for
   per-race data (action log, Joker queue, keypad history), chosen at start-up; entering and leaving reloads the app.
   In training mode the live client, cloud sync, analytics and advertising are never started. This needs one place that
   names the database and prefix; it is the only invasive change and needs its own tests.
2. **One module `app/simulator/`:** stage snapshots built on `demoSeed` (check-in, ready to start, mid-race, finishing,
   finished), the menu entry, a persistent TRAINING MODE banner with Pause / Resume / Speed / Reset / Exit.
3. **Arrival driver:** calls the same action a judge or input source uses (`recordLap` through the LIVE screen), never
   the store directly, with seeded timing and bunches. Manual tapping keeps working beside it.
4. **Race TV:** feed the real TV view from the training stores through an adapter to its public-data shape.

## Open questions
- Does simulated speed shorten laps (data) or accelerate the app clock? Shorter laps is safer: no engine timing change;
  the minimum lap interval must then be a training-race setting.
- Should the existing demo race move into the simulator (and leave My Races)?
- May a judge practise voice input in training mode?

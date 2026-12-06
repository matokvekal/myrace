# COMMISSAIRE Training Simulator (TASK-010)

Status: **approved by the owner 2026-12-05, released in 1.2.1-rc.27** (web only). Open limitations: TASK-015.

## How to open it
- App: side menu → **Open Simulator**.
- Directly: `/simulator.html`. Local preview: `VITE_SERVER_URL= DEV_API_PROXY= npx vite --port 3200`, then
  `http://localhost:3200/simulator.html`.

## What it does
- Full Race Simulation (Schedule → Results) or Quick Practice: Schedule, Check-In, Staging and Start, LIVE Cards,
  LIVE Keypad, Board, Finish, Results.
- One prepared race (the demo race: 40 riders, 8 categories, 2 waves). The screens, race engine, LOG, Undo, Joker,
  DNF/DSQ, bell, finish flag, styles and skins are the app's own.
- TRAINING MODE bar: Pause / Resume, speed ×1/×5/×10/×20 (the whole clock), manual or automatic arrivals, design,
  skin, Reset, Exit. Manual: the bar lists the bibs crossing now and the judge records them.

## How it is built (`src/app/simulator/`)
| Part | What |
|---|---|
| `simulator.html` + `shell/` | The bar and stage menu. Imports no app code. |
| `simulator-app.html` + `app/` | A frame with the real race screens and its own route table. |
| `sandbox/` | Installed in the frame BEFORE app code: `sim:` prefix on localStorage, sessionStorage and IndexedDB, own OPFS folder, only same-origin static GETs (no API, socket or other host; plus CSP `connect-src 'self'`), pausable clock over `Date`. |
| `data/scenarios.ts` | The simulated data provider: each stage's prepared state. |
| `engine/` | Arrival planner (pure) and the one way in: tapping the card / typing on the keypad. |
| `menuEntry.ts` | All the app knows: open it, and fetch its files for offline use. |
| `vite.simulator.config.ts` | Its own build, with no `VITE_*` settings (no server compiled in). |

Production changes outside the module: the side-menu entry (Classic and Modern), one Hebrew string, the second build
step in `npm run build`. No race screen, store, service or the service worker was changed.

## Rules
- Never add a "simulator" condition to a production component. Change the sandbox or the data provider instead.
- A new browser storage or network API used by the app (BroadcastChannel, Web Locks, Cache Storage…) must be added
  to `sandbox/isolate.ts` if a race screen can reach it.
- Tests: `src/app/simulator/__tests__/`, `tests/simulator.spec.ts` (includes: real storage and sync queue unchanged,
  no API request; run it in server mode too).

## Not included (later)
- Race TV practice.
- Simulated Audio, Vision, RFID or plugins: they would consume the planner's `Arrival`s
  (`input-sdk-architecture.md`); nothing is implemented.
- Automatic arrivals run while a LIVE screen is open.
- Offline: the app fetches the simulator's files a few seconds after My Races loads (about 1.9 MB uncompressed);
  Excel export, the map and the QR scanner are not kept.

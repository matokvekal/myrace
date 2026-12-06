# Broadcast Studio: progress

**Updated:** 2026-12-04 · **Release:** 1.2.1-rc.22 (web + API, migration 018) · **State:** approved by the owner and
released for the Linux agent to deploy.

## Milestones

| # | Milestone | State |
|---|---|---|
| 1 | Migration 018, shared rules (`src/shared/broadcast/studio.ts`) | Done |
| 2 | API (`server/src/studio/`), permissions, media, audit, playback | Done |
| 3 | TV: protection, advertisements, Rider Spotlight, stop signal, playback reporting | Done |
| 4 | Four screens and TV preview (`src/app/studio/`), Hebrew | Done |
| 5 | Verification, menu entry, documentation, release | Done |

## Decisions applied

1. Birth year only; publication needs recorded consent, a guardian's for a minor or an unknown year.
2. Organization membership and permissions are set by hand in the database.
3. Rider Spotlight: current category leaders, and riders chosen for before starts and between waves.
4. Playback totals and administrative audit log; no analytics.
5. Protection 3 min before a start, 2 min after GO, 60 s after a finish; final lap and finishers always.
   Configurable upwards only. Race information is never hidden.

## Verification (2026-12-04)

| Check | Result |
|---|---|
| Client unit tests | 1162 / 1162 with `--maxWorkers=3`. At default parallelism two runs each had 2 five-second timeouts (different tests); they pass alone |
| Server database tests (local PostgreSQL 18) | 281 / 281 |
| Server unit tests | 67 / 67 |
| Typecheck (client, server), production build, lint | Pass (lint: no errors, warnings only) |
| Release markers present in the built server | Pass |
| Browser walkthrough on the local stack | Four screens, preview moments, upload, consent, publish, Save, add race, permissions, venue TV, emergency stop (reached TV in 25 s), playback row, Hebrew right-to-left, phone width without sideways scroll |

Not run: the Playwright E2E suites, real TV or tablet hardware, Docker database, release packaging, anything on
production.

## Database changes: `server/sql/018-broadcast-studio.sql`

Additive, safe to re-run, no foreign keys, triggers or functions. Not applied to any real database.

- `account_members`: `canAdvertise`, `canRiderContent` (both `false` by default; reset when a member is removed).
- New tables: `race_broadcast`, `studio_ads`, `rider_profiles`, `broadcast_plays`.
- The API refuses to start until these tables exist.

## Setup and deployment

`docs/server/deployment.md` → "Broadcast Studio (migration 018)": backup, migration, media folder, settings,
permissions, rollback. A race enters the Studio when its **owner**, holding a permission, chooses "+ Add my race".
The side menu shows "Broadcast Studio" only to an account with a permission.

## Open issues (none blocks the release)

- Switching race or screen drops unsaved choices without asking; only closing the page warns, and only in the Planner.
- The side menu entry exists in the current menu; the redesigned menu (parallel work) must add it too.
- Classic layout has no Rider Spotlight. Spectator phones show no Studio content.
- Emergency stop reaches a screen in about 30 s. Unpublishing one ad lets its current airing finish.
- Playback totals can be low, and anyone holding the venue link can inflate them: not proof for billing.
- A venue screen link needs a published race.
- A legal review is needed before real rider data is published.
- Client unit tests can time out at full parallelism on a busy machine; they pass with fewer workers.

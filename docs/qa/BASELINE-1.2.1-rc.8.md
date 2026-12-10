# Regression baseline — 1.2.1-rc.8 (commit 35d5c36, branch fix/approved-results-visibility)

Recorded 2026-11-29. No application code has been changed. This is the reference every later feature
(overlapping waves, approved-results correction, UCI 80%/LAPPED, min crossing interval, Race TV,
UCI help modals) is compared against.

## 1. Current baseline (after the approved test-only changes)

| Suite | Result |
|---|---|
| Client unit (`vitest run`) | **122 files, 909 tests, all passed** (897 original + 12 ranking regression tests) |
| Server unit (`cd server && vitest run`) | **8 files, 34 tests, all passed** |
| Typecheck (`npm run typecheck`) | **passed** (client, test, shared) |
| Playwright e2e (`npx playwright test`, fresh dev servers :3000/:3001) | **87 passed, 17 skipped, 0 failed** (10.6 min) |
| Server DB suites (`npm run test:db`) | **PENDING** — isolated database not yet created (see §4) |
| API-backed Playwright specs (the 17 skipped) | **PENDING** — need the isolated database + local API (see §4) |

### First recording (before the test fixes): 897 unit, 34 server, 80 e2e passed / 17 skipped / 3 failed

## 2. The three e2e failures found at the first baseline — diagnosed and fixed (tests only)

None was an application bug. No application logic was changed.

1. `live-tracking.spec.ts` (PC and phone) — **outdated expectation.** It used a race dated 5 days ago and expected
   auto-refresh. Commit 35d5c36 (intentional, confirmed by the product owner) made the LIVE window 24 h from the race
   start, and a running wave no longer extends it. Proven: the same spec with the race dated today passed.
   Fix: the spec now uses today's date in the race time zone (Asia/Jerusalem).
2. **New** `live-window-expired.spec.ts` (PC and phone, 4 tests): an expired race (5 days ago, wave still "running" in the
   data) stops LIVE polling (no `/changes` request for longer than one full interval), shows NOT FINISHED, no active-wave
   strip, LIVE indicator off, "No Active Wave" on LIVE; a control test with a race inside its window DOES poll, so the
   "no polling" assertion can fail. (My first draft expected rider rows on an expired race's LIVE tab — wrong; the app
   correctly shows none. Test corrected, app untouched.)
3. `rider-edits.spec.ts` — **time-of-day-dependent locator.** The test sets a start time of `10:15`; the Riders list shows
   the elapsed time since start, which reads `10:15:46` at 20:30:46 and made `getByText("10:15")` match two elements.
   Reproduced exactly with the browser clock pinned to 20:30:46; passes at 14:00. Fix: the assertion now targets the
   "Start Time" field itself.

`TEST.md`'s generated inventory was refreshed with `node scripts/sync-playwright-inventory.mjs` (only the generated block
changed; 104 tests listed).

## 3. Phase A ranking protection (test-only, in `src/app/test/ranking/`)

- Frozen references `legacy/legacyRankRiders.ts` and `legacy/legacyCalculatePositions.ts`, verbatim from 35d5c36. **Never edit.**
- 1,000 seeded scenarios (seeds 1000–1999) through all five ranking paths (server engine, client `calculatePositions`,
  Board `buildCategoryResults`, spectator `rankLive` overall / by category, RESULTS `officialOrder`).
- `rankingDifferential.test.ts`: live vs frozen — identical. `rankingGolden.test.ts` + `fixtures/ranking-golden.json`:
  digest of every path on every scenario, recorded before any UCI work. **Never regenerate to make a run pass**;
  `UPDATE_RANKING_GOLDEN=1` exists only for a commit that is meant to change ranking, and must be called out in review.
- Guard sensitivity checked: a deliberately altered tie-break changed 892 of 1,000 scenarios (throwaway test, deleted).

## 4. Isolated database / API-backed baseline — what is pending and why

Docker Desktop's engine did not start on this machine (error dialog at launch, no route to docker.com; WSL
`docker-desktop` stopped). Replacement approved by the product owner: the local PostgreSQL 18 service, with a dedicated
database `commissaire_regression_test` and a restricted role `commissaire_regtest`.

- Setup script (prepared, **not yet run** — it needs a PostgreSQL superuser, which only the machine owner holds):
  `pg18-regression-setup.sql` (and `pg18-regression-teardown.sql`) in the session scratchpad. It creates exactly the role
  and the database, fails if either exists, and touches nothing else.
- Database tests: `TEST_DB_NO_DOCKER=1 TEST_DATABASE_URL=postgresql://commissaire_regtest:<pw>@127.0.0.1:5432/commissaire_regression_test npm run test:db`
  (the repo's guards require a `*_test` name on this machine).
- API-backed e2e: `server/scripts/e2e-stack.mjs` is hard-wired to the Docker database, so the stack is started by hand with
  the same environment (API on :4100 pointing at the regression database, Vite app on :3100), then
  `MULTIUSER_E2E=1 E2E_API_URL=http://localhost:4100 MULTIUSER_API=http://localhost:4100 E2E_BASE_URL=http://localhost:3100 npx playwright test …`.
- Nothing has been pointed at a production or application database.

## 5. Known limitations

- Server DB suites and the 17 API-backed e2e specs have no baseline yet (§4).
- Running several suites in parallel overloads this machine (a vitest worker crashed with `ERR_IPC_CHANNEL_CLOSED`);
  run suites one at a time.
- `docs/race-tv/ARCHITECTURE.md` and `docs/uci/IMPLEMENTATION-PLAN.md` are proposals; nothing in them is implemented.

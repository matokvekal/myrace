# Handoff to the Linux release agent — 1.2.1-rc.11

## 0. BLOCKER to resolve first: production is on 1.2.1-rc.10 (`1c711ee`) and that commit is NOT in this branch
- `git cat-file -t 1c711ee` fails in this repository and `git ls-remote origin` shows no commit `1c711ee`, no `rc.9`/`rc.10` tag and no branch whose `version.json` says rc.9/rc.10 (newest tag: `v1.2.1-rc.8`). The rc.10 source was never pushed to `origin`, so it could not be fetched, compared or merged from the Windows machine.
- This branch is based on `35d5c36` (1.2.1-rc.8). Whatever rc.9 and rc.10 changed in production is therefore **not** included. Do not deploy rc.11 over rc.10 until that is merged: it would silently undo those changes.
- To do (needs the rc.10 source pushed, e.g. `git push origin <rc10-branch>` from where it was built): `git merge 1c711ee` into `feature/uci-waves-correction-tv`, then check **migration numbers** (016 and 017 here may collide with migrations added in rc.9/rc.10 - renumber ours and update `server/deploy/release-markers.txt` and the `race_events_type_check` list if so), re-run the client/server/Playwright suites, and only then pack.
- Until then this release is documented, committed and pushed, but is NOT deployable.

Branch `feature/uci-waves-correction-tv` (base `35d5c36` = 1.2.1-rc.8). Built and tested on a Windows developer machine that has **no PostgreSQL and no way to deploy**. Everything below is for the Linux side. Do **not** merge into the production branch; this release goes to **TEST first**.

## 0b. Target check (mandatory first step)
Before any step, print and confirm the target: host name, `COMMISSAIRE_ENV`/domain, `current_database()`, and that the API's `shared/.env` points at the TEST database, **not** `commissaire`. If anything names production, stop and report. A database used for tests must end in `_test`.

## 1. Isolated PostgreSQL test environment (check, then use)
1. Is PostgreSQL ≥ 14 available on this server for a *separate* database? (`psql -l`; never touch `commissaire`.)
2. If yes, create `commissaire_regression_test` with a restricted login role (no superuser/createdb/createrole); keep the URL out of git and logs.
3. From `server/`: `TEST_DATABASE_URL=postgresql://…/commissaire_regression_test npm run test:db` (guards: name ends in `_test`, loopback host, or `TEST_DATABASE_ALLOW_REMOTE=1`). Docker variant: `npm run test:db`.
4. API-backed Playwright: `cd server && npm run e2e:stack`, then `E2E_API_URL=… npx playwright test` (17 specs skipped on the developer machine).
5. Report results per file. Required to pass before production:
   - Feature 3: corrections visible to `rederive`; refused correction rolls back events/version/`lastSeq`; amendment ids exist in `race_events`; version n+1 chain/signature verify and version 1 intact; only affected approvals withdrawn; scoped admin / counter / trial / revoked / writes-off members get 403; old `includeActionIds` amends unchanged; empty request 400; two concurrent amends serialise.
   - UCI: migrations 016/017 apply cleanly on a **copy** of production data; `RiderRemoved` events replay.
   - Existing suites unchanged (`races`, `lifecycle`, `podium-approval`, `results-approval`, `judge-checkin-sync`, `auth-isolation`, …).

## 2. Migration order (binding): migration → API → app
- `server/sql/016-uci-rule-flags.sql`, `server/sql/017-uci-removal.sql`, each in ONE transaction: `psql -1 -v ON_ERROR_STOP=1 -f …`. Both additive (new nullable/default columns; widened `race_events_type_check`).
- Then `node dist/db/migrate-cli.js --check` from the new release's `server/` (read-only).
- Old API + migrated DB is compatible; new API + unmigrated DB is refused by the gate.

## 3. TEST deployment
1. Build from the exact commit (clean tree): `server/deploy/pack-release.sh <sha> <out>` (checks `release-markers.txt`) and `server/deploy/pack-web-release.sh <sha> dist <out>` (checks `web-release-markers.txt`; build with `VITE_SERVER_URL=/`).
2. `sha256sum -c`, back up the TEST app folder, `receive` + `activate` via the deploy gate (automatic rollback on a failed health check).
3. Smoke on TEST only, on a throw-away race: health reports the commit; open `/share/<token>?view=tv` (auto rotation) and `&theme=night`; home shows LIVE/UPCOMING above FINISHED with prev/next arrows; create a category with 80%/LAPPED, remove and reinstate a rider; start a second wave (two-step confirm); amend an official result and see the category return to Provisional; set minimum lap to Off / 3 min.
4. Walk the manual acceptance checklist in `RELEASE-1.2.1-rc.11.md` §7.

## 4. Production — only if ALL are true
- Section 1 passed on a database that holds a **copy** of production data (migrations applied to the copy, existing races/results still correct, the frozen ranking unchanged).
- Production backup taken (`pg_dump -Fc`, restore tested on a scratch DB), previous release id noted (`status`), app folder backed up (`cp -a /var/www/commissaire …bak-<date>`).
- TEST smoke passed; no failing check anywhere.
- Then: migrations 016/017 → API `receive`/`activate` → app. Verify health, TV, home; smoke without modifying real race data. Roll back at once on any critical problem: `rollback` (API), restore the app backup; the database needs no rollback (additive migrations).
- If any database/data-integrity check cannot be completed: **stay on TEST** and record the production blocker.

## 5. Rollback
Previous release = what production runs now: 1.2.1-rc.10 (`1c711ee`). API: gate `rollback`. App: restore the backup folder (keep old `assets/`). DB: nothing to undo; do not drop the `RiderRemoved` constraint entry while such events exist.

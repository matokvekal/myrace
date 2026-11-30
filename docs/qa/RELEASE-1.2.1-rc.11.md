# Release candidate 1.2.1-rc.11 — final QA report

## 0. BLOCKER to resolve first: production is on 1.2.1-rc.10 (`1c711ee`) and that commit is NOT in this branch
- `git cat-file -t 1c711ee` fails in this repository and `git ls-remote origin` shows no commit `1c711ee`, no `rc.9`/`rc.10` tag and no branch whose `version.json` says rc.9/rc.10 (newest tag: `v1.2.1-rc.8`). The rc.10 source was never pushed to `origin`, so it could not be fetched, compared or merged from the Windows machine.
- This branch is based on `35d5c36` (1.2.1-rc.8). Whatever rc.9 and rc.10 changed in production is therefore **not** included. Do not deploy rc.11 over rc.10 until that is merged: it would silently undo those changes.
- To do (needs the rc.10 source pushed, e.g. `git push origin <rc10-branch>` from where it was built): `git merge 1c711ee` into `feature/uci-waves-correction-tv`, then check **migration numbers** (016 and 017 here may collide with migrations added in rc.9/rc.10 - renumber ours and update `server/deploy/release-markers.txt` and the `race_events_type_check` list if so), re-run the client/server/Playwright suites, and only then pack.
- Until then this release is documented, committed and pushed, but is NOT deployable.

Branch `feature/uci-waves-correction-tv` (from `35d5c36`, 1.2.1-rc.8). One commit per feature. **Not merged. Not deployed.**

## 1. Features

| # | Feature | Status | Commit |
|---|---|---|---|
| 1 | UCI 80% / LAPPED rules (category flags, alerts, double-tap removal, frozen versioned policy `commissaire-removal-v1`, help dialogs, ranking/export/signature/approval) | Done | `4434754` … `2192eeb` |
| 2 | Overlapping waves (explicit two-step "start anyway"; default stays one wave at a time) | Done | `dbfd1a7` |
| 3 | Correct an official result after an appeal (owner / full admin; new signed version; only affected categories lose approval) | Done on the server in memory-tested form; **DB path untested** | `d86b766`, `09cf4dc` |
| 4 | Minimum lap time: Off / 1 / 3 / 5 / 10 min chips on the existing race-level setting (0 disables everywhere) | Done | `09cf4dc` |
| 5 | Modular Race TV (auto scenes, never empty, ticker, sponsor slots, last-good data, scene error isolation) | Done | `0495934` |
| 6 | Judge dashboard (LIVE/UPCOMING on top, FINISHED newest first paged, compact filter, prev/next, same-day order, NOT FINISHED) | Done | `ed2d8cc` |

## 2. Release version and deployment status
- Version `1.2.1-rc.11` (`src/app/version.json`), release markers added (server: `RiderRemoved`, `correction_refused`; web: `tv-auto`, `race-filter`, `min-lap-seconds`).
- **Production: NOT released.** Safety gates that could not be completed: production DB backup, migration dry-run on a copy of production data, DB/API compatibility tests against PostgreSQL (no database available to this session; Docker did not start; the regression role failed login).
- **TEST: NOT deployed from this machine.** Repo rules: deploys are done by the Linux production agent from a GitHub release. The target environment (TEST vs production) must be confirmed on that side before any deploy.
- Production blocker, as authorised: critical DB/data-integrity checks not completed → TEST only, after the DB suites below pass.

## 3. Tests
Last combined run (before the version/marker bump): typecheck clean (client + server); client **141 files / 1078 tests passed**; server **11 files / 58 passed**; frozen ranking references and golden fixtures unchanged (1,000-scenario differential tests green).
Playwright (demo-race specs, mocked API): see the result line appended at the bottom of this file once the final run completed.

**Not run (documented):** `server/test/db/*` (needs PostgreSQL) and the 17 API-backed Playwright specs (`E2E_API_URL`). A database test must still prove, for feature 3: corrections are visible to `rederive`; a refused correction rolls back events/version/`lastSeq`; amendment ids exist in `race_events`; version n+1 chain/signature verify and version 1 is intact; only affected approvals are withdrawn; scoped admin / counter / trial / revoked / writes-off members get 403; old `includeActionIds` amends unchanged; empty request 400; two concurrent amends serialise. For UCI: migrations 016/017 apply on a copy of production; `RiderRemoved` events replay.

## 4. Database migrations
- `server/sql/016-uci-rule-flags.sql`: `categories.rule80`, `categories.ruleLapped` boolean default false (additive).
- `server/sql/017-uci-removal.sql`: nullable `removed*` columns on `riders`; widens `race_events_type_check` to include `RiderRemoved` (additive; no data rewrite).
- Feature 3 uses existing tables (`official_versions`, `category_approvals`, `race_events`): no migration.
- Both must be applied before the new server starts (older server + migrated DB is compatible; new server + unmigrated DB is not).

## 5. Known limitations
- A rider who has finished cannot be removed after the race is official; only reinstatement is possible then.
- After an amendment, spectators with an already-open public page need a reload (polling had closed after Finish Race).
- The client's amend control is shown to anyone with Team view + results update; the server enforces owner / full-scope admin (a mismatched user gets a 403).
- Race TV: themes (`theme=`), scene veil transition and `tvspeed=` preview are done; sponsors are static config only.
- Dashboard: **horizontal previous/next race navigation inside Schedule and the NOT FINISHED mark for expired races were not built.** Home shows LIVE/UPCOMING and FINISHED sections; "See All" keeps the old search/sort/favorites list.
- Min lap: values outside the quick choices (30 s, 90 s, …) remain reachable through "Other…".
- A pre-existing test (`LIVE refresh rule`) used a UTC date for an Asia/Jerusalem race day and failed for two hours each night; the test was corrected, the app was not changed.

## 6. Rollback
- Web/server: redeploy the release production runs now (1.2.1-rc.10, commit `1c711ee`) with the existing pack scripts; never edit a published release.
- Database: migrations 016/017 are additive and the old server ignores the new columns, so no DB rollback is needed. Take a backup first; if a restore is ever required, restore that backup. Do not drop the `RiderRemoved` constraint entry while such events exist.
- Feature flags are data, not code: UCI rule checkboxes default off; the min-lap default for existing races stays 60 s.

## 7. Manual acceptance checklist
**UCI**: tick 80% / LAPPED on a category → Live cards show alerts when a rider is past 80% of the leader's first lap / lapped → double-tap a running rider → remove with the rule → rider leaves the order, shows the rule label → reinstate restores → Results, Board, public RESULTS, export/import show the removal → ranking of races without removals is unchanged.
**Overlapping waves**: start wave 2 while wave 1 runs → blocked notice → "Start anyway" asks a second confirmation → both waves run; Cancel keeps one wave.
**Official correction**: Finish Race → Approve → as owner open Results → rider → "Amend the official result" → reason → change laps/status → new official version; that category shows Provisional until approved again; other categories stay approved.
**Min lap**: Off / 1 / 3 / 5 / 10 min chips; Off lets two quick taps both count; 3 min refuses a second tap within 3 min; the same value on a second judge's device.
**Race TV**: `/share/<token>?view=tv` (no tab) rotates scenes; before the race → preview + next start; wave running → live standings; between waves → coming up next; after Finish Race → results with Provisional/Official; kill the network → last data stays, flagged stale; `&tab=live` still shows the single Live view.
**Dashboard**: LIVE/UPCOMING tiles first; finished below, newest first, "Show more"; filter icon → status multi-select, year, month, name; Clear; DOWNLOAD still at the bottom.

## Appendix — final Playwright run (2026-11-30)
Full suite: **88 passed, 17 skipped (API-backed), 5 failed** — all five in `tests/live-motion.spec.ts`. Cause: the spec built the race day from a UTC date while the app judges it in Asia/Jerusalem, wrong for two hours every night (the run was at ~22:30 UTC). Spec corrected (test only); `live-motion.spec.ts` re-run: **7 passed**. No app change. The remaining specs were not re-run after that one-line spec fix (they do not use that date).

## Appendix — independent QA review of features 4-6
Defects found and fixed: (4) the Min lap row was a `<label>`, so tapping its text forwarded to the "Off" chip — now a `div` with a regression test; (5) a throwing last-resort scene left a blank screen — the boundary now shows a plain "Race TV" card; `eligible()` throwing is treated as not eligible; ticker/sponsors have their own boundary. Left as is (by design, documented): Recap mode keeps its own 6 min lap filter even when the race is set to Off; a stale "upcoming" race stays in the top row (with NOT FINISHED after 24 h), nothing is finished automatically.

## Appendix — final run after features 5 and 6 were completed
Typecheck clean (client + server); client 142 files / 1087 tests; server 11 files / 58 tests; frozen `ranking-golden.json` untouched since its creation commit. Full Playwright: 94 passed, 17 skipped (API-backed), 1 failed (`wave-start-blocked`, passes alone; with `wave-overlap` and `waves-leaderboard` it failed in one earlier run each only while the machine was loaded, and passed on re-run — load flakes, not code). Features 5 (themes, transition, Playwright auto-rotation) and 6 (prev/next, same-day ordering, NOT FINISHED) are now complete. Deployment: see `DEPLOY-HANDOFF-1.2.1-rc.11.md`.

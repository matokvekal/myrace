# Commissaire — Current State (resume here)

**Updated:** 2026-12-30 · **Read with:** `AGENTS.md` (rules + procedures), `CLAUDE.md` (detailed feature notes),
`docs/BACKLOG.md` (tasks)

## 1.2.1-rc.48 DEPLOYED (web only, verified 2026-12-30): development stopped, waiting for owner feedback
- Production web = rc.48 (`c4d6851`, SW `commissire-v10`); API unchanged at `c2b71ad`. All 511 files match the package.
- TASK-041..047 on `feature/brand-identity` (pushed, not merged), one commit each; server and shared code unchanged.
- Regression: typecheck, lint 0 errors; unit 1385/1385 (one timer-after-teardown error from CheckInModern.test.tsx,
  unchanged code, passes alone); server 391/391; browser 191 passed, 15 skipped; CI green.
- Production smoke (signed out): phone sizes, themes, Hebrew RTL, offline reload, camera page. Not checked there:
  signed-in flows, real iOS/Android installed PWA, real camera hardware.
- Known, older than rc.48: Hebrew sign-in page has untranslated English text and the eye icon overlaps the password
  placeholder; white box around the Google button in dark theme.

## 1.2.1-rc.47 DEPLOYED (web only, verified 2026-12-29): development stopped, waiting for owner feedback
- Production web = rc.47 (`0d62a6b`, SW `commissire-v9`); API unchanged at `c2b71ad`. All 515 files match the package.
- Branch `feature/brand-identity` (pushed, not merged). Schedule redesign (TASK-041) still awaits approval.
- Next: owner's real-phone camera test. No further changes without approval.

## 1.2.1-rc.46 release readiness (2026-12-25): ready, waiting for the owner's approval to publish
- Deploy `releases/1.2.1-rc.46-final/` (commit `c2b71ad`). NOT the 2026-12-24 archives: they switch on Firebase analytics.
- Server: typecheck, 50 test files including the database tests (throwaway local PostgreSQL 18 cluster; Docker cannot start).
- Client: typecheck, lint, 1344 unit tests passed; one unhandled `document is not defined` after teardown
  (`liveClient.ts` `fallbackNeeded`, raised during `startStaleRiders.test.tsx`; that file passes alone).
- Browser: 205 tests, no failures, in parts (the single run was stopped for low memory).
- Packaged API smoke test: a picture survives removing the old release folder and restarting; other accounts 404.
- Not done: real-phone trial, publishing, deployment.

## VISION COLLECT 1.2.1-rc.46 (2026-12-24), `feature/vision-collect`: release archives built locally, NOT pushed or deployed
- Capture window is time-based (5 s before, 2.5 s after). No migration. Production: API rc.44, web rc.45 (merged into the branch).
- Deployment steps and storage path: `docs/vision-collect/VISION-COLLECT-DEPLOY.md`. Needs the owner's approval.
- 2026-12-24 targeted checks: collector 34, server collect/admin/env 46, browser vision-collect 3, typecheck, lint passed.

## VISION COLLECT (TASK-038, 2026-12-23), branch `feature/vision-collect`, not released
- Built in this working tree: `plugins/vision-collect`, `server/src/collect`, `src/shared/collect`, `src/app/plugins`.
  Docs: `docs/vision-collect/`. No database migration. Off unless `VISION_COLLECT_ENABLED` + `VISION_COLLECT_DIR`.
- Committed on the branch (not pushed, merged or deployed). Defaults: 250 ms capture, 300 s buffer. Second independent review
  done; its storage, offline, label and count findings are fixed (those fixes were not reviewed again).
- Regression 2026-12-23: typecheck, lint (0 errors), 177 unit files, 50 server files passed. Browser: the single run died
  out of memory; in 4 parts 183 passed, 7 failed; all five files with failures passed when rerun alone.
- Not done: real-phone trial (battery, heat, rate, free storage), release, deployment. Owner: consent for the pictures.
- `schedule-manage.spec.ts` and `actionLogStorage` failed once earlier on 2026-12-23 and passed in the regression: load-sensitive on this PC.

## 1.2.1-rc.44 (2026-12-18): VISION private beta, PUBLISHED as prerelease `v1.2.1-rc.44`, handed to the Linux agent (not deployed from here)
`feature/vision-beta` fast-forwarded into `main` (3993a3f, pushed). Assets: WEB, API, `vision-assets-f4f47e0bd428.tar.gz`, SHA256SUMS, `025-vision-beta.sql`;
steps (backup, migrations 022-025 as missing, deploy, `VISION_ENABLED`, `bootstrap-cli mictavim@gmail.com`, entitlement) are in the release notes.
Tested here: VISION e2e on a local PostgreSQL stack (pass), installer on the archive, Playwright last run passed. NOT run: server DB tests (no Docker), real phone.
Production deploy + enabling VISION for the owner only are pending the Linux agent. Packing note: `pack-vision-assets.mjs` fails on Windows (GNU tar reads `E:` as a host); the archive was finished by hand — add `--force-local` later.

## Next release: TASK-032 (icons) + TASK-033 (legal acceptance, off) — on `main`, not released
- Icons: share / scan-QR and the labelled "TV mode" button.
- **The next API release needs migration `server/sql/024-legal-acceptances.sql` run first** (the API refuses to start
  without it, even though the feature is off). Keep `LEGAL_ACCEPTANCE_ENABLED` unset until the documents are approved.
- Migration 024 and the publish transaction are not yet run against a database: run the server DB tests on `*_test`.

## 1.2.1-rc.45 (2026-12-19, branch `feature/vision-beta`): VISION field-test fixes. WEB-ONLY: no API change, no migration, no new model files
Owner request after the first field test; private beta permissions unchanged (platform administrator + customer entitlement; nothing else touched).
- **Load speed:** the camera preview opens first; the models download and start beside it (small spinner until ready). Model and runtime files are
  cached on the device under the asset RELEASE version (`av=`, from the ticket answer), not the ticket URL, so they are downloaded once.
  Only the selected models are fetched or started. Download and initialization are measured separately (`visionReport().loadTiming`, status line).
- **Finish line:** horizontal by default, 80% wide, draggable up/down; the crossing logic follows the line (`travelAxis`), front camera = riders come
  down the picture, rear = go up. Stored per camera under `vision.line.v2.<cameraId>` (the old vertical default is no longer read).
- **Calibration on the picture:** quadrant tap, yellow zone (move/resize), line drag; applied at once, saved per camera; locked while the race is ACTIVE
  (padlock = one minute). Settings keep only models and thresholds (+ name and zoom).
- **Sound:** speaker icon, default ON, per device; one beep per crossing the app registered (`vision:result` = registered). The lab page keeps its own beep.
- **Automatic:** no start/stop. Status READY / ACTIVE / FINISHED / ERROR from `vision:raceState` (`src/app/vision/raceState.ts`); before the start and after the finish
  nothing is registered, recorded or heard. Waves/bib rules stay with the shared engine (`isRacing`, `recordLap`).
- Tests: plugin `tests/horizontalLine.test.ts` (unit), `tests/embed-e2e.mjs` (real Chromium, fake camera: preview-first, cold/warm cache, drag, lock, lifecycle),
  `camera-smoke.mjs`; app `src/app/vision/__tests__/raceState.test.ts`. NOT run here: `tests/app-e2e.mjs` / `app-clip.mjs` (need `npm run vision:stack`; selectors updated),
  a real phone (portrait was checked with a fake square picture only), the full regression suite (release gate).

## TASK-034: VISION camera POC (2026-12-16), branch `feature/camera`
- Works in its own worktree `E:\DEV2026\commissaire\race-pwa-vision`; committed there (tag `vision-baseline-a`), not pushed.
  Disposable plugin `plugins/vision`: not in the app, no core change, not merged.
- Review fixes done; strategies A-D measured on synthetic data (`plugins/vision/docs/STRATEGIES.md`). Waiting for the
  owner's phone test (`plugins/vision/docs/PHONE-TEST.md`). No race integration before that.
- 2026-12-17 (worktree, UNCOMMITTED, not pushed): Baseline A frozen in `baseline/`; fixes to tracking, scoring, exports,
  phone guide; strategies B-D re-measured with all engines; numeric model trained (`training/`); four real phone clips
  analysed (private, git-ignored `footage/`); crossing order/time module (`crossing/`). Report:
  `plugins/vision/docs/results/real-footage.md`. Findings: real plates are read far worse than synthetic ones; the
  numeric model is worst on real plates; box-corner crossing time is within ~1 frame on the one usable clip; group
  and same-frame crossings untested. Owner to review 14 flagged numbers in `plugins/vision/footage/review.jpg`.
- 2026-12-17 (later, worktree `feature/camera`, committed there, not pushed): Strategy F built and QA'd; a single 3072 px detector pass matches its two
  tiles (so its gain is resolution); requirements for VISION as a product (tracks A and B, licensing, audio) in `plugins/vision/docs/VISION-REQUIREMENTS.md`
  and TASK-035; licence register in `docs/PLATE-DETECTOR-PLAN.md`. Harness for the owner's phone tests: `https://192.168.10.21:5190/` while the PC runs it.
  Nothing integrated, merged, pushed or deployed.
- 2026-12-17 (even later): direction changed to an integrated feature-gated VISION BETA for a field trial in 2-3 weeks (TASK-036, plan `plugins/vision/docs/BETA-PLAN.md`).
  In the plugin, uncommitted: debug overlay (blue/yellow/green boxes, adjustable line, live list, beep), per-crossing evidence store, front/rear camera role (Strategy G).
  UPDATE 2026-12-17 (late): owner approved the integration. Branch `feature/vision-beta` in worktree `race-pwa-vision` (from main 21fcbba): phase 1 (entitlements,
  master switch, private-beta administrator-only gate), migration 025 (vision_race_settings / vision_cameras / vision_observations, additive), shadow observations,
  camera heartbeat with licence limit, temporary in-memory evidence transfer, judge-only VISION page with Harvey balls and Evidence Viewer, two-model lane, report module.
  **Database tests are written but not run: Docker Desktop cannot start on this machine.** Not merged, not pushed, not deployed. See plugins/vision/docs/BETA-PLAN.md.

## 1.2.1-rc.43 (2026-12-16): rc.42 + migration 023 fix (API + web)
- Migration 023 now inserts itself into `schema_migrations` (deploy gate). rc.42 is a DRAFT: do not deploy it.
- Mandatory before production: `admin.test.ts` on an isolated Linux `*_test` DB (see `docs/admin-management.md`). Not run on the build machine.
- Unchanged from rc.42 (admin module) and rc.41 (branding).

## 1.2.1-rc.42 (2026-12-15): Platform Admin (API + web, migration 023)
Dashboard, Customers (usage, entitlements, limits), Users, Races, Audit log; English + Hebrew. See `docs/admin-management.md` (bootstrap command,
deployment prerequisites). **Deployment prerequisite:** migration 023 on a COPY of production, and `server/test/db/admin.test.ts` green in an isolated
`*_test` database. Neither was run here (no Docker). Tested here: typecheck, admin client + catalog unit tests. Not enforced: limits, retention, suspension.

## 1.2.1-rc.41 (2026-12-15): COMMISSAIRE branding. WEB-ONLY release: no API change, no database migration
Also replaced the typed wordmark in My Races (Classic + Modern header, drawer), the public race page header and the default TV bumper (lockup). Checked: print pages, service worker v6 → v7, landing, My Races header, TV header (classic, via guest-share mock). To verify manually in production: sign-in screen, installed PWA icon, TV Connect screens, dark themes of the new headers.
New logo system from `docs/brand/commissaire-logo-package` (README there is the source of truth); runtime files in `public/brand/`, tokens in
`src/app/styles/brand.css` (`--cm-*`, brand only: no status or theme colour changed). `components/brand/BrandLogo.tsx` swaps colour / reversed with the
theme (dark, night = reversed; TV follows its outdoor theme). Replaced: landing hero + top bar, sign-in, TV header, default bumper mark, print pages
(report tables, Race QR), favicon.ico / svg / 32 px / apple-touch, PWA icons (same file names, manifest id / scope / start_url / name kept, theme_color
#29ABE2). Service worker CACHE_VERSION v7 (precaches favicon + brand files); old cube favicon.ico backups deleted. Tested: typecheck, 23 related unit files, one
screenshot check of the landing page (light, dark). **Not checked:** sign-in screen, TV header, installed PWA, print preview. Left unchanged on purpose: the Modern TV
logo picker (shields / cubes, approved design), `public/logo.png` (sponsor demo data), dead `HeaderLogo`. Unsure: arch hero on the landing page replaces the cube
illustration; the "Race Control" caption stays as text beside the lockup. Release rc.41 needs web build, pack, publish (no migration, no API change).

## 1.2.1-rc.40 (2026-12-15): TASK-031 Phase A pilot readiness, merged into main
Children's privacy (server masking in `projectPublicState`, `shared/race/publicNames.ts`; category + rider settings; hidden rider shows `#bib`),
Official-results labels (public Results + TV), Print Race QR and Race Readiness (SCHEDULE → Manage), sync badge says "Needs review" instead of
"Synced" when Actions were rejected, "Commissire" typo fixed.
**Migration 022 (additive, 3 nullable columns) is NOT validated against a database yet — deployment prerequisite:** the Linux agent runs it on a COPY
of the production database first (`psql -1 -v ON_ERROR_STOP=1 -f server/sql/022-children-privacy.sql`, then `migrate-cli --check`), then production.
Not run here: server database tests (Docker would not start; no local PostgreSQL credentials). Tested: typecheck, lint (0 errors), unit 170 files,
server unit tests, full Playwright once. Known limits: public exports are the same projection (no separate export endpoint); team/club of a child is not masked.
Rollback of 022: drop the three columns (nothing reads them before rc.40).

## 1.2.1-rc.39 (2026-12-13): TV Connect background video, web only change
`public/tv/bg-v1.mp4` (2.2 MB) on the pairing, expired and "No active race" screens (`docs/tv-connect.md`).
Tested: `tests/tv-connect.spec.ts` and playback in desktop Chrome; not on a real TV. Published for the Linux agent.

## 1.2.1-rc.38 (2026-12-13): TV Connect (TASK-030), branch `feature/tv-connect`, from rc.37, not merged
Published as a prerelease for the Linux agent; feature off unless `TV_CONNECT_ENABLED=true`. No migration.
Details: `docs/tv-connect.md`. Tested: TV server tests, `tests/tv-connect.spec.ts` + `guest-share`, real-API pairing,
load 100 / 500 / 1,000. Full regression stopped on the owner's instruction (not run). Not tried on a real LG TV or phone.

## 1.2.1-rc.37 (2026-12-12), branch `feature/race-management`
SCHEDULE approval status, INFO "Not specified", Check-In Edit dialog, BOARD palettes + TOP 3 / Show all, Organizer
report by wave and event type, race report summary by wave. Targeted tests only (no full regression, owner's choice).
No new migration (019-021 already in production). Not merged into main.

## 1.2.1-rc.36 prepared (2026-12-12): TASK-028 + TASK-029, branch `feature/race-management`, NOT released
Built: rider list share/print, Results list view, organizer report, TEAM role table, REPORT, Schedule → Manage, Add
Judges (existing / manual), Pending / Joined / Synced / Removed status, Restore, judge history, Share Invitation.
New strings are translated to Hebrew only (the other languages cover a small part of the app).

**Tested 2026-12-12:** type check, lint (0 errors); unit 1268/1269 (the one failure is TASK-020, its file passes alone);
server database tests 299/299 (includes 019-021; local PostgreSQL 18 with `TEST_DB_NO_DOCKER=1`, not the CI's 16);
browser suite: all pass after fixing six specs that hardcoded port 3001 and a stale mock in `race-report.spec.ts`
(30 files' tests rerun, not the whole suite); `multiuser` and `event-judges` pass on a real local API.

**Remaining (owner)**
1. Manual review of TEAM and the TASK-028 screens (`docs/server/testing.md`, "Manual review"), and a check on real phones.
2. Approval to merge / release. A GitHub prerelease makes the Linux agent deploy, so none was published.
3. Server: apply migrations 019, 020 and 021 before starting the new API; check 019 on real `race_members`,
   `invitations` and `trial_links` rows.
4. TASK-027 (Results Management audit) is still PENDING and separate.

## 1.2.1-rc.34: LIVE fits the visible mobile viewport, web-only hotfix
Owner report: on a phone, the browser's bottom address bar covered part of LIVE. Root cause: no app regression (manifest,
service worker, navigation and LIVE layout unchanged); LIVE was open in a browser TAB, where the container's `100vh` (= the
viewport with the bar hidden) put the bottom of LIVE behind the bar. Fix: `height: 100dvh` with `100vh` fallback on the LIVE
container (`heat/[heatId]/heat.module.css`), nothing else. The installed app shows no address bar at all. Regression test
`tests/live-viewport.spec.ts` (browser-tab and installed-app heights, Cards + Keypad, requires the dvh rule). Existing issues
found, not fixed: TASK-025 (landscape phone gets the tablet zoom), TASK-026 (install banner covers the keypad's bottom row).
Next on owner request: TASK-027 Results Management audit (review first, report before changes).

## 1.2.1-rc.33: "No Bib" (was Joker) + podium logo everywhere, web only
**No Bib:** every visible "Joker" text is now "No Bib" (Live toolbar button NO BIB, strip "No Bib (n)", card "? No Bib", resolve window
"No Bib #n", toast, Race Setup checkbox; Hebrew ״ללא מספר״). Code names and storage keys (`commissaire.joker*`) unchanged, so saved taps
survive. **Logo:** the Race TV Shields (04) podium replaces the 0.3 logo in every app icon (in-app logo + favicon transparent; install icons
on `#0b0f14`); old files in `public/logo-backup/0.3/`; SW `CACHE_VERSION` v6. Also fixed: `tsconfig.test.json` lacked `@/share/*`
(rc.32 typecheck failed on `boardStyleStore.test.ts`). Checks: typecheck, `tests/joker.spec.ts`, `unknownRider.test.tsx`,
`serviceWorker.test.ts`, landing page screenshot.

## 1.2.1-rc.32: Holo / Vegas / Galactic on BOARD and Race TV (TASK-024), web only
Four circular ~32 px icons (owner's artwork in `assets/designIcons`, `components/design/DesignIconPicker`): Current, Holo Blue, Las Vegas
Gaming, Galactic 2200. **Race TV:** icons sit right after AUTO in the controls bar; `TvSettings.design` (link `design=` wins, then
`commissaire.tvSettings.v1`, default current) sets `<html data-tv-design>`; CSS `share/broadcast/tvDesigns.css` swaps the shared `--tv-*`
tokens (both layouts) and adds materials to Modern. Independent of AUTO, layout and colour theme; Outdoor theme keeps white/black.
**BOARD:** `stores/boardStyleStore` (`commissaire.boardStyle.v1`, per device, default current), icons in the BOARD toolbar,
`raceMode/boardDesigns.css` keyed on `data-board-style` / `data-part`. Presentation only; right profile column, partner strip and ticker
untouched (no new profile/ad features). Checks: typecheck, lint, `boardStyleStore.test.ts`, `LiveBoard.test.tsx`,
`tests/design-icons.spec.ts` (TV Classic+Modern switching, AUTO stays pressed, survives reload); TV screenshots reviewed. BOARD visuals
not browser-tested beyond the existing unit tests.

## 1.2.1-rc.31: three new LIVE card styles (TASK-023), web only
Owner-approved 2026-12-06 from the LIVE Design Simulator: **Holo Blue** (`holo`), **Las Vegas Gaming** (`vegas`), **Galactic 2200**
(`galactic`) in the LIVE Cards Style picker (main menu → Preferences, LIVE menu → Race Setup) and the Training Simulator's
style list. Presentation only (`heat/[heatId]/liveCardsNew.css`, fonts `liveCardsFonts.ts`); same DOM, same race logic; the four
old styles and the default are unchanged. Light / Dark / Sun = the app's light / dark / contrast theme. Compact header (rows
tightened, about 50 px less than Sunlight), 4 cards per row on phones (3 below 330 px). Checks: type check, lint (0 errors),
store unit test, `tests/live-cards-styles.spec.ts` (all 7 styles give the Original's results; 4 per row, no overflow, header
shorter, at 390 and 430 px, three themes) and `tests/simulator.spec.ts`. Full regression = GitHub CI. See TASK-023.

## 1.2.1-rc.30: Modern design for screens 06-11, UI redesign closed (TASK-014)
Published 2026-12-05, waiting for the Linux deploy (rc.29 can be skipped):
https://github.com/matokvekal/myrace/releases/tag/v1.2.1-rc.30 (commit `7e9b66d`, `main`).
CI passed on a rerun; the first unit-test job failed on the clock, not the release (TASK-022).
Web only; API unchanged (`05b9ae04d685`). One Modern design layer (CLAUDE.md, "Modern design layer"): BOARD, RESULTS
and standings, public spectator, race setup, account and invitations, landing and legal, app-wide windows. Classic,
LIVE, Race TV and Broadcast Studio unchanged. Includes the Training Simulator.
**Owner reviews all screens after deployment and gives one consolidated list of feedback.**
Not checked by screenshot: Team page, trial pages, import wizard steps, photo import, finish-race and merge windows,
audit log, update/install prompts. They carry the same generated rules. Not tried on real phones.
Open, separate from the redesign: TASK-017 (finish is not atomic), TASK-018 / TASK-020 (intermittent tests), TASK-022.

## 1.2.1-rc.29: START layouts (TASK-012), web only
Three Modern START layouts, theme kept after reload, Training Simulator unchanged in scope and included.
Checks: type check, lint (0 errors), unit 1227/1228 (TASK-020 flaky, passes alone), browser 136 + 25 guest, 14 skipped
(need a real server). Under full CPU load several browser tests timed out and passed on one rerun.
**Next:** TASK-014, screens 06-11 with one shared Modern design layer; the owner reviews all screens afterwards.

## 1.2.1-rc.27: Training Simulator (2026-12-05)
Owner approved the Simulator (TASK-010, `docs/training-simulator.md`); released as rc.27, web only (API stays
`05b9ae04d685`). rc.26 is live in production (front page identical to the release archive); its two-device sync check
has not been reported.

## Now: 1.2.1-rc.28 published (GO is saved in one step, TASK-016), waiting for the Linux deploy
https://github.com/matokvekal/myrace/releases/tag/v1.2.1-rc.28, commit `5f420ad`, web only; deploy and check steps are
in the release notes. Before release: type check, lint, 1228 unit tests, 137 browser tests (14 need a real server).
**Next (owner approved, no per-screen approval):** TASK-012 (START layouts A, B, C; A default for Modern; Classic
unchanged; mockups `docs/ui-redesign/04-start/preview.html`), then TASK-014 screens 06-11 and the full UI inventory.

## Now: 1.2.1-rc.26 published (web only); waiting for the Linux deployment and production verification
- Release: https://github.com/matokvekal/myrace/releases/tag/v1.2.1-rc.26 (commit `e8bc9f4`, `main`). Deploy steps are in its notes.
- **Contents:** Check-In (Bib Plates | Bib Grid), empty Schedule, LIVE redesign (TASK-008), and the never-published
  rc.25 Race TV work (TASK-013: sports priority, TOP 3 FINISHERS, BIB plates). API unchanged (`05b9ae0`).
- Relay (TASK-011) and Plugin SDK (TASK-009) are separate PENDING tasks.
- Deployment is the Linux agent's; this machine deploys nothing. Release notes carry the instructions.
- The `race-pwa-studio` worktree still holds its own copy of the rc.25 work, uncommitted. It is now in `main`; that
  worktree must take `main` before any further Race TV change (its `version.json` says rc.25: do not publish that).

### Not verified for rc.26
- **End-to-end synchronization against a real API** (multi-device specs): Docker Desktop did not start on this machine.
  Sync, shared-rules and server code are unchanged since rc.24; covered by unit tests only.
- Real phones, sunlight, one-handed use, microphone on a device, a real TV.
- Known, pre-existing: keypad bottom row is cut off on a phone held sideways (844×390), same in rc.24; race screens
  never opened online are not available offline.
- Careful: `.env.development.local` points `npm run dev` at the **real cloud** API. Preview and test with
  `VITE_SERVER_URL=` and `DEV_API_PROXY=` empty.
- TASK-002: PENDING until the inventory review ends: `docs/tmp/TMP_cleanup-inventory.md`.

The sections below describe earlier releases (the latest released build is newer than they say; see
`src/app/version.json`).

## Broadcast Studio MVP — release 1.2.1-rc.22 (web + API, migration 018), 2026-12-04
Approved by the owner and released; **deployment is the Linux agent's**. Off by default and permission-based.
Progress and open issues: `docs/broadcast-studio/PROGRESS.md`; setup, backup and rollback: `docs/server/deployment.md`.

**Updated:** 2026-11-09 · **Read with:** `AGENTS.md` (rules + procedures), `CLAUDE.md` (detailed feature notes)

## V1.0 — FINAL RELEASE (feature freeze, 2026-11-09)
| Item | Value |
|---|---|
| App version | **1.0.0** (`src/app/version.json`) |
| Branch / tag | `feature/trial-access` (based on 0.3.6 `ba62014`), tag **`v1.0`** — not merged into `main` |
| Scope | everything in 0.3.6 + **Keyboard Layouts** (10 layouts, Settings → KEYBOARD preview, per-device choice, Original A1 unchanged) + **Quick Trial Access** (migration **014**) + Cards / Keypad segmented control (CSS only) |
| Migrations | 013 `category-approvals` (0.3.5) and **014 `trial-access`** — additive, apply in order |
| Production env | `TRIAL_ACCESS_ENABLED=true`; `TRIAL_LINK_ISSUERS` defaults to `mictavim@gmail.com` (must be a VERIFIED email on that account) |
| Deployment | Linux production agent only (AGENTS.md §6). Never from Windows. |

**After V1.0:** Version 1 is frozen — bug fixes and user-feedback improvements only; enhancements go to the V1.1 backlog
(`docs/v2/DEVLOG.md`). Known V1.1 candidates from the release QA: owner can PATCH a trial judge to admin
(members route doesn't refuse it); client issuer check is a constant (`TrialLinks.tsx`) — keep it in step with
`TRIAL_LINK_ISSUERS`; KeyboardStudio texts not translated to Hebrew; a device already in a trial ignores a link to
another race; a person can get a new trial from the same link while uses remain (bounded by maxUses / link expiry).

---

## 1. Version, branch, commit, release
| Item | Value |
|---|---|
| App version | **0.2.0** (`src/app/version.json`) |
| Branch | `feature/v0.2-phase1` (pushed to `origin`; **not merged into `main`**) |
| Release commit | `047e47a5a5aa` ("Release 0.2.0 …"); later commits on the branch are docs only |
| GitHub release | `release-047e47a` — server + web archives + `SHA256SUMS` + install notes (incl. DB backup + migrations 011/012) |
| Production | **NOT deployed.** On 2026-11-07 `https://commissaire.us/api/v1/health` reported release `eeebf7e` (0.1.15 API; client 0.1.17). Deployment must be done by the Linux production agent from the release (this machine has no production access, and the project rule forbids deploying from it). |

## 2. Implemented in 0.2 (all on the branch)
- **Judges on one race (Phase 1):** per-race switch "Judges can record in this race" (`races.memberWrites`, owner only, default OFF); roles admin / start / counter / check-in / **results** / viewer with wave/category scope; invitations by link/QR (and email for verified emails); accept/decline/revoke; only the CURRENT owner can grant admin or Team-write overrides (incl. via invitation accept).
- **Original creator** (`races.createdByUserId`, immutable): only the creator soft-deletes a race, even after ownership transfer; others only hide it.
- **Audit:** all race changes in `race_events`; owner/admin operations as server-written `RaceAdmin` entries (publish, transfer, delete/hide, join code, invitations, member-writes) in the same transaction; org events in `audit_logs`.
- **Laps:** first write wins per rider + lap (a later report within the race's minimum lap time → not applied, reason `duplicate`, kept in the log); Results-judge corrections (lap count, DNF/DSQ/DNS, clear) with **Undo** as a new audited event (stale undo refused, reason `stale`); ranking after an upward correction = corrected count + last ACTUAL crossing (no invented times).
- **Sync/offline:** outbox in IndexedDB; refused actions KEPT for review ("N not applied" sheet, Dismiss only by the user); `duplicate` treated as resolved; LIVE **Sync** button (flush → authoritative snapshot, queue kept); one writer per race on the device (change sets and reloads never interleave); older snapshots never applied; concurrent-tap fix (positions from the live store).
- **Organizations backend** (no UI): accounts (personal + organization), members, judge-pool invitations, org races, `audit_logs`. Org creation = pending; admin rights granted in the DB only.
- **UI:** Team panel (judging switch, roles, link/QR with per-link roles, picker resets, email-verification hint), Results correction panel, Sync button, Info sharing behind an icon (modal).
- **Test infra:** isolated Docker PostgreSQL for DB tests (`cd server && npm run test:db`); full local stack for multi-browser E2E (`npm --prefix server run e2e:stack`, `--stop`).

## 3. Architecture and important files
| Area | Files |
|---|---|
| Shared rules (server + app) | `src/shared/race/{roles,access,actions,engine,state}.ts` |
| Server authorization | `server/src/races/access.ts` (`loadMembership`, `phaseAccess`, `isCreatorOf`) |
| Server actions (only write path) | `server/src/races/actions.ts` (`processActions`, `isDuplicateLap`, `checkUndoTarget`) |
| Server audit | `server/src/races/audit.ts` (`logServerEvent`), `server/src/accounts/accounts.ts` (`logAudit`) |
| Members / invitations | `server/src/members/routes.ts` |
| Organizations | `server/src/accounts/{routes,invitations,orgAccess,accounts}.ts` |
| Realtime | `server/src/realtime/socket.ts` (`refreshMemberSockets`, `refreshRaceSockets`) |
| App sync client | `src/app/services/live/liveClient.ts` (outbox, flush, applyChanges, loadSnapshot, syncRaceNow) |
| Live screen | `src/app/race/[id]/heat/[heatId]/{page.tsx,useLapRecording.ts}` |
| Team / sharing UI | `src/app/live/{TeamPanel,InvitePage,SyncNowButton,RejectedActions,RaceServerButton}.tsx` |
| Results corrections | `src/app/race/[id]/results/ResultCorrection.tsx` |

## 4. Database migrations and API changes
- **011-team-phase1.sql:** `races.createdByUserId` (backfill from snapshot seq 0), `races.memberWrites`, `invitations.declinedAt`, role `results` in both role CHECKs, `RaceAdmin` event type, reasons `stale` + `duplicate`.
- **012-organizations.sql:** `accounts`, `account_members`, `account_invitations`, `audit_logs`, `races.accountId` (+ backfill of personal accounts and race accounts).
- Both additive, no FKs/triggers (policy). Apply in order, each with `psql -1 -v ON_ERROR_STOP=1`, BEFORE the new API. 0.1.17 still runs on the migrated schema (rollback needs no DB restore).
- **New/changed API:** `PUT /races/:id/member-writes`; `GET /races/:id/history` rider projection adds `actionId`, `undone`, `laps`; `GET /races/:id/changes` reads one REPEATABLE READ snapshot; `POST /races`, `/races/publish` accept optional `accountId`; decline sets `declinedAt`; `/accounts`, `/organizations/*`, `/account-invitations/*`, `/me/account-invitations/*`. Release markers in `server/deploy/release-markers.txt`.

## 5. Tests and known issues
- Server unit + DB: **178/178**. Client unit: **617/617**. Typecheck: only 2 pre-existing errors (test files). Web + server builds OK.
- Multi-browser E2E (`tests/event-judges.spec.ts`, local stack): every step passes; the final Board comparison differs only in the elapsed time of riders still on course (two live clocks read a moment apart) — test artifact.
- Baseline (pre-0.2) failures: `docs/v2/baseline-issues.md` (guest-share ×8, create-race:36, i18n:44, ui-smoke:14; flaky full-race-e2e and CheckIn under load).
- Known limitations: email invitations need a verified email (password sign-ups → use link/QR; verifying via email-code would delete the password — needs a backend decision); Start/Finish controls not hidden by role (refused on use); Live doesn't leave on revocation (taps refused + listed); a lap shorter than the race minimum is refused permanently (use a correction); two judges entering the same RECAP lap both count; Team page doesn't refresh live.
- Deferred org QA findings (medium/low): accept/revoke lock order, concurrent accepts 500, `raceAccountFor` re-check after lock, invitation preview shows `forEmail`, invite volume limits — see `docs/v2/DEVLOG.md`.

## 6. Pending tasks and priorities
1. **Deploy 0.2.0** (Linux production agent, from `release-047e47a`), then confirm `/api/v1/health` reports `047e47a5a5aa`.
2. **Next feature: Rapid Lap Entry** — spec + OPEN questions: `docs/v2/rapid-lap-entry.md`. Not started.
3. Merge `feature/v0.2-phase1` into `main` — only with the user's approval.
4. Deferred 0.2 scope: Management UI (organizations), plans/limits/billing, Super Admin, org QA findings, multi-race client isolation audit, invitation list in the app.
5. Baseline e2e failures and the 2 type errors.

## 7. Resuming work — exact steps
1. `git checkout feature/v0.2-phase1 && git pull`; read `AGENTS.md`, this file, then `docs/v2/DEVLOG.md` (decisions) and the task doc.
2. Start Docker Desktop. Server tests: `cd server && npm run test:db`. Client: `npx vitest run`, `npm run typecheck`.
3. Multi-user E2E: `npm --prefix server run e2e:stack`, then `MULTIUSER_E2E=1 E2E_API_URL=http://localhost:4100 MULTIUSER_API=http://localhost:4100 E2E_BASE_URL=http://localhost:3100 npx playwright test tests/event-judges.spec.ts --workers=1`; stop with `npm --prefix server run e2e:stack -- --stop`.
4. Never touch production or `server/.env`; never deploy from this machine; never merge to `main` without approval.

## VISION private beta (2026-12-18, worktree race-pwa-vision, branch feature/vision-beta)
Integrated camera slice built and committed on the feature branch only (not merged, not pushed, not deployed). See `plugins/vision/docs/BETA-PLAN.md` section 6 and `PHONE-TEST.md`. Migration 025 is additive and the only one. Rollback: `VISION_ENABLED` off, entitlement `vision.enabled` off, or remove `plugins/vision` and its import in `vite.config.ts`.

## 2026-12-29: brand applied locally, UI proposals waiting for approval

Branch `feature/brand-identity` (not pushed, nothing deployed). `63ebfea` = brand identity (TASK-039), independent.
TASK-040/041: proposals only, in `docs/design/2026-12-29-ui/preview.html` (uncommitted; rebuild with `build.py`).
No production component changed. **Waiting for the owner to choose; do not implement before approval.**
Open defect, not fixed: `docs/design/2026-12-29-ui/CLASSIC-DARK-DEFECT.md`.

2026-12-29 (later): owner likes the card direction. Added "Race day, refined" (date badge, current race on top, today's header and navigation). Waiting for approval.

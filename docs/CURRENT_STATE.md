# Commissaire — Current State (resume here)

**Updated:** 2026-12-04 · **Read with:** `AGENTS.md` (rules + procedures), `CLAUDE.md` (detailed feature notes),
`docs/BACKLOG.md` (tasks)

## Now: TASK-003, Screen 03 (Check-In) design (IN_PROGRESS)
- Screens 01 and 02 are owner-approved and released in **1.2.1-rc.24** (web only; the API stays rc.23 `05b9ae0`).
  Production reported `05b9ae0` before the release. Deployment is the Linux agent's; this machine deploys nothing.
- rc.24: https://github.com/matokvekal/myrace/releases/tag/v1.2.1-rc.24 (`main` = `18e6f6e`).
- Next release (after rc.25), prepared on branch `feature/screen-03-check-in`, **not published**:
  Screen 03 Check-In (Bib Plates default | Bib Grid) and the empty Schedule state (TASK-007). Waiting for the owner's
  local preview approval. Release notes draft: `docs/tmp/TMP_next-release-notes.md`.
- rc.25 (Race TV, web only): **not published** as of 2026-12-04 (no tag on origin). Another local session handles it
  (worktree `race-pwa-studio`, `feature/tv-priority-top3`): publish it first, then merge it here.
- Owner's order (2026-12-04): approve Check-In → release it **together with** TASK-007 → TASK-008 LIVE registration
  screens, **before Screen 04**. Study every keyboard and button variant before the Stitch proposals; keep all
  functionality and registration logic; **no LIVE redesign code before design approval**.
- Check-In preview (cloud API off): `VITE_SERVER_URL= DEV_API_PROXY= npx vite --port 3010 --strictPort` (Git Bash), then
  `/docs/tmp/TMP_checkin-preview.html?layout=plates` or `?layout=grid` (`&reset=1` resets the demo race).
- Owner (2026-12-04, later): publish this as **rc.26** (if free) after race-pwa-09 publishes rc.25: merge it, run
  regression tests, publish. TASK-008 started in parallel; this session stays the sole owner of this worktree.
- TASK-008: study done (`ui-redesign/05-live/ANALYSIS.md`, screenshots in `05-live/current/`). **No proposals yet:**
  Stitch MCP: two generations timed out, a third (Flash-Lite) answered but no screen is listed or downloadable. Waiting
  for the owner to check the web canvas. Full brief per mode, variant and device: `05-live/STITCH-PROMPTS.md`. No LIVE
  code changed. Owner: keep RECAP, Joker and all controls; design for one hand, two hands, tablets, sun, rapid arrivals.
- **Resumed 2026-12-04 (new session; no other local session was reachable).** Keypad generations A (Sunlight) and B
  (Night) did land: saved in `ui-redesign/05-live/stitch/`. Three Cards requests timed out, no screen appeared; Cards
  directions A/B/C are LOCAL mock-ups, not Stitch: `docs/tmp/TMP_live-cards-preview.html` (side by side) and
  `TMP_live-cards-mockup.html` (interactive), both open straight from disk. Waiting for the owner's choice. Open: Joker /
  bib / RECAP stay hidden unless the owner says otherwise (so Joker cannot be started today); how directions map to the
  light / dark / sun themes; keypad shapes 2-5 not drawn. rc.25 still not on origin; `race-pwa-studio` has uncommitted
  work. Race mode unit tests rerun: 91/91 pass, type-check reports no errors.
- **2026-12-05, LIVE Cards (TASK-008):** four styles (Sunlight default, Night, Metallic, Original), supporting windows and
  reserved Vision / CAM-MIC places built; **uncommitted, in the same working tree as the unreleased Check-In work**.
  Results and limits: `ui-redesign/05-live/AUDIT.md`. Preview (cloud off): `VITE_SERVER_URL= DEV_API_PROXY= npx vite
  --port 3200 --strictPort`, then `/docs/tmp/TMP_live-preview.html`. Waiting for the owner; no release.
- TASK-009 (plugin architecture / input SDK): proposal in `docs/input-sdk-architecture.md`, PENDING.
- Check-In verification: type-check and lint pass (warnings only); the first full unit run crashed out of memory
  (4 workers); the rerun with 2 workers passed (154 files, 1188 tests). Browser tests and build still to run after rc.25
  is merged.
- TASK-002 got an extended documentation/governance brief (in BACKLOG.md), not started.
- TASK-006 (horizontal scrolling) cancelled by the owner: pinch-zoom.
- Seen in one full browser run only: `wave-start-blocked.spec.ts` failed, then passed 6/6 alone (intermittent).
- Later, minor: filter popup is still the shared Classic look; some timeline words stay English in Hebrew.
- Order of screens: `docs/ui-redesign/INVENTORY.md`. Approved Screen 01 designs: Stitch project "COMMISSAIRE APP UI"
  (`4899327763075244991`), exports in `docs/ui-redesign/01-home/stitch/approved/`.
- TASK-002: PENDING until the inventory review ends: `docs/tmp/TMP_cleanup-inventory.md`.
- Known, not caused by this work: 3 Race TV browser tests fail on `de92756` too; `wave-overlap` and
  `syncBadgeCompact` have failed under load and pass alone; race screens never opened online are not available offline.
- Careful: `.env.development.local` points `npm run dev` at the **real cloud** API. Preview and test with
  `VITE_SERVER_URL=` and `DEV_API_PROXY=` empty.

## Race TV sports priority + sidebar TOP 3 FINISHERS: release 1.2.1-rc.25 (web only), 2026-12-04
TASK-006, owner-approved. Automatic Race TV only; no server change or migration. Rules: `docs/race-tv/MODERN.md`
"Sports priority". Deployment is the Linux agent's.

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

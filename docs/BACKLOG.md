# Commissaire: task backlog

Rules: `CLAUDE.md` → "Task workflow". Status: PENDING · IN_PROGRESS · DONE · BLOCKED. Priority: HIGH · MEDIUM · LOW
(assigned by Claude when the owner gives none). A PENDING task is started only with the owner's approval.
Current progress: [CURRENT_STATE.md](CURRENT_STATE.md). Older single-task note: `backlog/approve-results.md`.

| ID | Task | Priority | Status |
|---|---|---|---|
| TASK-001 | Approved UI redesign: Race Portal B (Metallic Edition) + Side Menu A | HIGH | DONE |
| TASK-002 | Project cleanup and documentation governance | MEDIUM | PENDING |
| TASK-003 | Modern design for the remaining screens, one at a time | HIGH | DONE |
| TASK-004 | Broadcast Studio: non-critical follow-ups (released in 1.2.1-rc.22) | LOW | PENDING |
| TASK-005 | My Races Modern: production feedback and design-fidelity audit | HIGH | DONE |
| TASK-006 | Horizontal scrolling on all screens (phone): cancelled, was accidental pinch-zoom | HIGH | DONE |
| TASK-007 | Schedule empty state: never an empty page (Classic and Modern); built, ships with the next release | MEDIUM | IN_PROGRESS |
| TASK-008 | LIVE rider registration screens: study, document, design (critical) | HIGH | IN_PROGRESS |
| TASK-009 | Open Plugin Architecture and Input SDK (future; proposal documented, not implemented) | LOW | PENDING |
| TASK-010 | COMMISSAIRE Training Simulator (full race + quick practice, isolated, offline) | HIGH | DONE |
| TASK-011 | Relay races (with RFID integration) | LOW | PENDING |
| TASK-012 | Screen 04: START; owner approved all three designs, judge chooses (Preferences → START Layout) | HIGH | DONE |
| TASK-013 | Race TV: dynamic sports priority, sidebar TOP 3 FINISHERS, category-colour BIB plates | HIGH | IN_PROGRESS |
| TASK-014 | Remaining Modern UI redesign (Screens 04, 06-11 + full UI inventory), released incrementally | HIGH | DONE |
| TASK-015 | Training Simulator: remaining limitations | LOW | PENDING |
| TASK-016 | Wave start is not atomic: a reload during GO can leave categories running with no riders on course | HIGH | DONE |
| TASK-017 | Finish actions (Finish start / category / wave) are saved write by write, like GO before TASK-016 | HIGH | PENDING |
| TASK-018 | Intermittent unit test `finishRacePending` ("offline" case) failed once in CI | MEDIUM | PENDING |
| TASK-019 | Second judge's offline GO leaves a "not applied: locked" entry for the saved wave | LOW | PENDING |
| TASK-020 | Intermittent unit test `rejectedActions` (send timer under load) | MEDIUM | PENDING |
| TASK-021 | Button style (skin) may be lost after a reload outside My Races | LOW | PENDING |
| TASK-025 | Phone in landscape gets the touch-tablet zoom: LIVE overflows and scrolls | MEDIUM | PENDING |
| TASK-026 | "Install Commissaire" banner covers the bottom keypad row on LIVE (browser tab) | MEDIUM | PENDING |
| TASK-027 | Results Management: Chief Commissaire corrections audit (laps, lap times, penalties, re-ranking) | HIGH | PENDING |
| TASK-028 | Race management improvements (rider list share, standings view, organizer report, TEAM, REPORT, Schedule hub) | HIGH | IN_PROGRESS |
| TASK-029 | TEAM: Add Judges, pending assignments, judge status, removal/restore, judge history (org-ready) | HIGH | IN_PROGRESS (built and tested; 1.2.1-rc.36 prepared, waiting for the owner\'s manual review) |
| TASK-030 | TV Connect MVP: pair a smart TV with a public race (commissaire.us/tv), behind a flag | HIGH | IN_PROGRESS (rc.38 built; LG and phone tests, then enable: owner) |
| TASK-032 | Clearer icons: share for publishing, scan-QR for TV/scan, labelled "TV mode" button; ships with the next release | MEDIUM | IN_PROGRESS |
| TASK-033 | Legal, Terms of Use and Privacy update; acceptance records (off until the owner approves) | HIGH | IN_PROGRESS |
| TASK-034 | VISION Track A: camera BIB recognition research and benchmarking (disposable plugin `plugins/vision`) | HIGH | BLOCKED (built and tested on the PC; waits for the owner's phone test) |
| TASK-036 | VISION BETA field trial (feature-gated, shadow mode, about 2-3 weeks): slices S0-S10 | HIGH | IN_PROGRESS (S0-S2 built in the plugin; S3+ pending the owner's go-ahead on the main branch) |
| TASK-035 | VISION Track B: product administration, licensing, UX and integration (requirements only) | HIGH | PENDING (needs owner approval after Track A review) |
| TASK-037 | Share on an existing race sends the new graphical invitation by default (same race, data and registration link; no re-create/edit) | MEDIUM | PENDING (owner approval needed; wording says "ride" - confirm it means race) |
| TASK-038 | VISION COLLECT: private collection of judged-crossing pictures for future training | HIGH | IN_PROGRESS (built and tested on the PC on `feature/vision-collect`; real-phone trial, release approval: owner) |
| TASK-039 | Brand identity replacement from COMMISSAIRE-Apple-brand-kit (no deploy until approved) | HIGH | DONE (rc.47) |
| TASK-040 | Race catalog cards redesign: 3 prototypes, then implementation only after approval | HIGH | DONE (rc.47, "Race day, refined") |
| TASK-041 | Race setup Schedule tab redesign after the main-menu Schedule: 2 prototypes, approval first | HIGH | DONE (rc.48; real-phone check by the owner) |
| TASK-042 | Design system review (brand palette as reference, contrast, outdoor use); no global theme change without approval | HIGH | DONE (rc.48; real-phone check by the owner) |

---

## TASK-001: Approved UI redesign (given 2026-12-04)

1. Appearance option in the side menu: **Classic** (existing, stays the default) / **Modern** (Race Portal B Metallic
   Edition + Side Menu A). Persisted locally; switches without reload.
2. Both use exactly the same business logic, hooks and state, API, database records, authentication and permissions,
   race information and statuses, favourites, downloaded races, offline data and sync, search and filtering,
   navigation and actions. No duplicated logic or separate stores. Switching never deletes, resets or modifies data.
3. Modern follows the Stitch design faithfully; all existing functionality kept even if Stitch omitted it; no invented
   menu items, permissions, features or navigation; management actions only for authorized users.
4. Premium metallic look with excellent outdoor readability and strong text contrast; responsive for mobile, tablet
   and desktop; race cards must look excellent even without photos.
5. Classic and Modern presentation kept separate over shared logic, so Classic can be removed later without affecting
   functionality or data. No other screens redesigned; Race TV, backend API and database schema unchanged.
6. Verify switching preserves all data and actions; regression tests, typecheck, lint, build; local previews and
   screenshots of both designs.

**DONE:** approved by the owner 2026-12-04; committed locally, not pushed or deployed.

**Acceptance:** the owner has seen the implemented design locally. **No commit, push or deploy until approved.**

---

## TASK-002: Project cleanup and documentation governance (given 2026-12-04)

**Status: PENDING.** The owner keeps it pending until the inventory review is finished (2026-12-04). First deliver a **KEEP / MOVE / MERGE / DELETE inventory** for
the owner's approval; nothing is moved, merged or deleted before the owner approves execution.
Inventory delivered 2026-12-04: [tmp/TMP_cleanup-inventory.md](tmp/TMP_cleanup-inventory.md) (awaiting approval).

### Requirements (given 2026-12-04, replace the truncated end of the first message)

- Consolidate all permanent project documentation under `/docs/`.
- Keep the required root files: `README.md`, `CLAUDE.md`, `AGENTS.md`, `LICENSE`.
- Consolidate duplicate documentation.
- Remove obsolete documents and unnecessary temporary files.
- Create a central documentation index.
- Update broken references after moving files.
- All future temporary documents use the `TMP_` prefix and are stored under `/docs/tmp/`.
- Prefer updating existing documents over creating new ones.
- Protect active work in other worktrees, especially Broadcast Studio.
- Do not delete application files, tests, migrations or configurations without verification.

### First message, as received (its end was cut off)

> # COMMISSAIRE — Project Cleanup & Documentation Governance
>
> After completing the current UI redesign task, perform a project-wide cleanup.
>
> ## 1. Repository Audit
>
> Scan the entire repository and identify:
>
> - Duplicate Markdown documents.
> - Outdated specifications and implementation plans.
> - Obsolete documentation.
> - Temporary files and screenshots.
> - Unused design exports.
> - Debug files and obsolete development artifacts.
> - Abandoned scripts and unused files.
>
> ## 2. Documentation Organization
>
> Consolidate project documentation under `/docs/`.
>
> Recommended structure:
>
> - `/docs/architecture/`
> - `/docs/features/`
> - `/docs/development/`
> - `/docs/deployment/`
> - `/docs/testing/`
> - `/docs/security/`
> - `/docs/ui-redesign/`
> - `/docs/race-tv/`
> - `/docs/broadcast-studio/`
> - `/docs/tmp/`
>
> Reuse existing directories where appropriate.
>
> Keep required root *(message ends here; completed by the requirements above)*

### Extended brief: Documentation, Governance and Project Cleanup (given 2026-12-04, PENDING)

Extends the requirements above. Received while the UI redesign session was working on TASK-008; **not started**. The owner
decides whether that session switches to it or a separate documentation agent takes it.

**Role:** responsible for documentation, project organization and governance; NOT for functional application development.

**Phase 1, full audit:** review the repository, existing documentation, Git history, release notes, backlog,
specifications and available worktree status. Recover all previously discussed requirements, decisions, unfinished tasks,
known bugs and future features. Do not silently discard any requirement.

**Phase 2, organization** under `/docs`, with sections: Product and requirements; Architecture; UI/UX and approved Stitch
designs; Race engine and UCI rules; Race TV and Broadcast Studio; Camera Vision and CAM/MIC; Relay and RFID; Server and
database; Security; Testing and simulation; Deployment and releases; AI Factory, BMAD and governance; Backlog and known
issues; Temporary files. One authoritative document per subject. Review duplicate AGENT.md files, obsolete documents,
broken references and outdated specifications. Keep required root documentation files. Temporary documents and
screenshots use the `TMP_` prefix under `/docs/tmp`. Prepare a cleanup proposal before deleting anything.

**Phase 3, backlog recovery:** every requirement recorded, including: all 11 UI redesign screens; Classic and Modern
appearances; all LIVE keyboard and button registration variants; both Check-In layouts; race-specific visual
backgrounds; Schedule empty state; Race TV sports-priority rotation; TOP 3 FINISHERS and category-colored BIB plates;
Broadcast Studio, advertising and rider profiles; unsaved-changes protection in Studio; camera-based rider recognition
using multiple smartphones; autonomous single-phone race registration; offline camera event buffering and
deduplication; CAM/MIC device monitoring and push-to-talk; finish-line photos and configurable retention; relay races
and RFID integration; UCI compliance and result approval; spectator functionality and historical races; server
scalability and future dedicated customer environments; database backups, recovery and future high availability;
security and permissions; simulator and isolated testing environments; AI Software Factory and BMAD learning roadmap;
existing failed, skipped and intermittent tests.

**Phase 4, governance.** Every task has: unique ID; description and requirements; priority; status; dependencies;
acceptance criteria; responsible agent; relevant documents; release version when applicable. Distinguish: Proposed,
Approved, In development, Implemented, Tested, Committed, Published, Deployed, Verified in production. Never mark DONE
from implementation or an intended release alone.

**Phase 5, agent coordination:** separate worktrees and clear ownership. Windows development agents develop, test,
commit and publish releases; the Linux agent deploys published releases only. Documentation agents do not modify
functional code, interfere with active worktrees or publish application releases. Preserve database migration rules,
security requirements and the offline-first architecture.

**Phase 6, report:** (1) complete documentation inventory; (2) proposed directory structure; (3) consolidated backlog;
(4) missing requirements; (5) duplicate and obsolete documents; (6) known bugs and technical debt; (7) actual release
and deployment status; (8) recommended cleanup actions; (9) decisions requiring owner approval.

**Limits:** verify current repository evidence rather than trusting earlier reports. No deleting files, implementing
features, changing production code or deploying without explicit approval.

---

## TASK-003: Modern design for the remaining screens (given 2026-12-04)

Inventory delivered 2026-12-04: [ui-redesign/INVENTORY.md](ui-redesign/INVENTORY.md). Starts after the final Screen 01 corrections. **No Screen 02 code before the owner approves Screen 01, and wait for
approval after every screen.**

- Review all existing designs in the "COMMISSAIRE APP UI" Stitch project.
- Inventory: map each Stitch design to the existing React screen; list the controls and functionality each design is
  missing; present the proposed implementation order.
- Then implement the remaining screens one at a time. For every screen: keep Classic and add a Modern presentation;
  use the existing global Appearance setting; share business logic, state and data; keep the approved visual identity;
  responsive, Hebrew RTL and all existing themes; keep offline behaviour and permissions; local visual preview and
  regression tests.
- Do not invent functionality from Stitch mockups. Do not modify Race TV. Do not interfere with the Broadcast Studio
  worktree. Do not push or deploy without approval.

---

## TASK-004: Broadcast Studio follow-ups (recorded 2026-12-04, release 1.2.1-rc.22)

None blocks the release. `main` at `140f10e` holds the Studio.

1. Redesigned side menu (Classic and Modern) must show the Studio entry: `useStudioEntry` in
   `src/app/studio/useStudioEntry.ts`, test id `nav-studio`, text key `nav.studio`. Check this when merging `main`.
   **Done** in the merge into `feature/stitch-ui-redesign` (2026-12-04), covered by `main/__tests__/studioEntry.test.tsx`.
2. Switching race or Studio screen drops unsaved choices without asking (only closing the Planner warns).
3. Classic TV has no Rider Spotlight; spectator phones show no Studio content.
4. Emergency stop reaches a screen in about 30 s; unpublishing one ad lets its current airing finish.
5. Playback totals can be low or inflated by anyone with the venue link: not proof for billing.
6. A venue screen link needs a published race.
7. Legal review before real rider data is published.
8. Client unit tests can time out at full parallelism; they pass with fewer workers.
9. CI on `main` is red since before rc.22: 3 Playwright TV tests (`live-motion`, `live-tracking`, `tv-row`).
10. Independent QA review of Broadcast Studio (AGENTS.md) was not run.

---

## TASK-005: My Races Modern, production feedback (given 2026-12-04)

- Status filter buttons move into the filter popup; "Saved" becomes a compact heart; search and icons on one row.
- No large empty-state panel when completed races exist; no second Create button when the header has +.
- The premium Metallic card is the default for ALL races, with no image needed: rich metallic gradients, CSS brushed
  texture, strong typography, branded accents, date blocks, status indicators; no plain white or grey fallback.
  Photos are optional. Completed cards compact, several columns on wide screens.
- Fidelity audit against the approved Stitch Race Portal B, element by element: calendar date tile, branded top strip,
  condensed type, compact badges, elegant heart, title/details separation, optional cover images.
- Preserve Classic, filters, permissions and functionality.

**Acceptance:** side-by-side comparison and preview shown to the owner. **No release before approval.**

**DONE:** approved by the owner, with the Download a Race alignment fix (full width on phones, centred below the grid on
wider screens, LTR and RTL); released with Screen 02 in 1.2.1-rc.24. Minor visual refinements may follow later.

---

## TASK-006: Horizontal scrolling on all screens (given 2026-12-04)

**CANCELLED by the owner the same day:** accidental pinch-zoom on their phone; resetting it fixed everything. No global CSS or
layout change. (A phone-emulation audit of the screens had found no sideways movement.)

Owner report: horizontal scrolling happens on ALL application screens on their phone, not just My Races.

- Investigate as a global layout regression; compare against rc.22; fix the root cause.
- The whole page must stay horizontally fixed, except components explicitly designed to scroll sideways.
- Test all screens, both appearances, all display modes. High priority: before the next release.

## TASK-007: Schedule empty state (given 2026-12-04, include in the next release)

Classic and Modern, even with no riders imported and no waves configured:

- Show the existing race date and scheduled start time; keep the timeline layout.
- Show a Race Start marker at the scheduled time.
- Show "Waves not set yet" when no waves are configured; waves with no riders display normally.
- Never an empty Schedule page. Actual race data only, no invented placeholders. Hebrew and English.

## TASK-008: LIVE rider registration screens (given 2026-12-04)

**Final brief (owner, 2026-12-05):** `docs/ui-redesign/05-live/FINAL-REQUIREMENTS.md` (verbatim, replaces earlier partial
requirements where they differ). Approved visual reference: `docs/ui-redesign/05-live/approved/`. IN_PROGRESS: faithful
A/B/C, keypad, Joker, Plugins menu, rider window, known fixes, tests. No publish/deploy before review.

**Order (owner, 2026-12-04):** next after the Check-In + Schedule release, **before Screen 04**. Study every existing
keyboard and button variant before the Stitch proposals. No LIVE redesign code before the owner approves a design.

**The most critical screens in COMMISSAIRE.** Two primary modes: **Keyboard Mode** (including all existing variants) and
**Button Mode**. Highest level of UX attention and regression testing in the whole redesign. Starts after TASK-007 and
the Check-In release preparation.

Before designing anything:
1. Study and document all existing registration modes, variants, controls, interactions and business rules.
2. Capture screenshots of every existing variant.
3. Understand how judges use these screens during real races.

Design objectives: professional sports-oriented UI/UX; maximum registration speed; minimal eye and finger movement;
large comfortable touch targets; excellent outdoor sunlight readability; clear immediate visual feedback after a rider is
registered; prevention of accidental actions; efficient use of phone and tablet space; preserve all existing information,
indicators and registration capabilities.

Critical restrictions: do not rewrite the registration engine; do not change registration behaviour; do not modify
timing, ranking, lap counting, validation, offline synchronization or race rules; reuse existing components, hooks and
business logic; preserve every existing variant; Classic stays fully functional and unchanged; no animations that could
delay registration.

**Progress (2026-12-04, resumed by a new session, owner brief "Resume UI/UX Redesign"):** KEYPAD A and B Stitch screens
exist; CARDS directions A, B, C are local mock-ups (Stitch timed out). Waiting for the owner's review.

**Owner, 2026-12-05:** CARDS A Sunlight (default), B Night, C Metallic Plates plus Original approved; selectable under
main side menu, Preferences, LIVE Cards Style; saved per judge; both card skins kept; only presentation differs. The
design must cover the whole LIVE workflow (cards and states, rider window, LOG and undo, controls, Joker, RECAP, search,
filters, dialogs, warnings, timer, status) with a component-by-component audit checklist and an interactive preview.
**Zero functional regressions:** registration workflows regression tested in all four styles; no release until
equivalence is verified. Auxiliary controls: show the existing Joker workflow and audio controls; reserve compact,
empty places for future camera/video and CAM/MIC status in Cards and Keypad; hide unavailable features; respect flags,
permissions and visibility rules; no new camera or audio functionality.

**Progress 2026-12-05:** four Cards styles built locally (uncommitted, unreleased) with the supporting windows and the
reserved Vision and CAM/MIC places; audit and equivalence results in `docs/ui-redesign/05-live/AUDIT.md`. Waiting for
the owner's preview. Keypad designs not built.

Deliverables before any production code: a dedicated Stitch design proposal for **each** existing mode and variant, with
side-by-side comparisons against the current implementation.

## TASK-009: Open Plugin Architecture and Input SDK (given 2026-12-05)

**Status: PENDING. Do not implement without approval. Do not modify the existing registration engine.** Proposal:
`docs/input-sdk-architecture.md`. The UI redesign (TASK-008) must stay independent of it.

Requirements (owner): the race engine is independent of the rider registration input source. Future adapters: manual
registration, voice recognition, camera recognition, RFID, chip timing systems, Garmin/GPS, third-party integrations.
Principles: standardized, versioned rider input events; shared validation and deduplication; offline-first; device
identification and health monitoring; plugin permissions and isolation; no direct database access by plugins; the
existing race engine remains the single authority for race logic; future open-source SDK for external developers.

## TASK-010: COMMISSAIRE Training Simulator (given 2026-12-05)

Requirements (both owner messages), existing code and proposed minimum changes: `docs/training-simulator.md`.
DONE: approved by the owner 2026-12-05 and released in 1.2.1-rc.27 (production deployment by the Linux agent).

## TASK-011: Relay races (recorded 2026-12-05 as its own task)

PENDING, not started. Earlier mention (TASK-002 phase 3): "relay races and RFID integration". Requirements not yet
given by the owner. RFID input itself belongs to the plugin architecture (TASK-009).

## TASK-012: Screen 04, START (recorded 2026-12-05)

PENDING. Owner: "Do not start designing additional screens. After production deployment, we will review the application
and continue with Screen 04 — START."

---

**Progress (2026-12-05):** analysis `docs/ui-redesign/04-start/ANALYSIS.md`; three alternatives (A Metallic Plates,
B Next Start Hero, C Start Rail) in `docs/ui-redesign/04-start/preview.html`. Stitch timed out twice, so these are
hand-built mockups with the approved Modern tokens. No app code until the owner chooses.

**Approved (owner, 2026-12-05): implement A, B and C; no further design approval needed.** After the TASK-016
hotfix, in a separate release.
- Preferences → START Layout; A is the default for Modern; the judge's choice is persisted.
- Switching layouts loses no race state. All staging, rider selection and start functionality is preserved.
- One shared business logic for the three. Classic unchanged.
- Hebrew, English, Light, Dark and Sun. All three work in the Training Simulator.
- Run regression tests and prepare the next release.


## TASK-013: Race TV sports priority and TOP 3 FINISHERS (given and approved 2026-12-04)

Numbered TASK-006 in the Race TV session. Never published as rc.25; ships in **1.2.1-rc.26**. DONE once verified in production. Rules: `docs/race-tv/MODERN.md` "Sports priority". Ticker, rankings, official
statuses, judging and manual views unchanged.

Minor refinements the owner may ask for later (none requested yet):

1. The TOP 5 screen appears at once, even while another category is on its last lap.
2. The existing ticker says "winner on the line: … (provisional)", more definite than the sidebar.
3. Public RESULTS still lists only approved categories before Finish Race; unapproved TOP 5 lists are on TV only.
4. Full-screen breaks stay blocked while slower riders are still finishing.
5. Classic has the rotation and TOP 5 screen, but no sidebar. Its footer note sits under the QR code (older).
6. Not tried on real race data or a real TV.

## TASK-014: Remaining Modern UI redesign (given 2026-12-05)

IN_PROGRESS. Owner (2026-12-05, after approving the Simulator): continue immediately after the rc.27 release; release
improvements incrementally; do not wait for the whole redesign; **do not wait for the Linux deployment before the next
screen's design proposals** (this replaces the earlier "verify production first" condition). Each screen: professional
design alternatives, local preview for approval before code is released.

Screens, in this order:
- Screen 04: START and rider staging.
- Screen 06: BOARD.
- Screen 07: RESULTS and standings.
- Screen 08: Public Spectator.
- Screen 09: Race Setup: rider list, categories, wave configuration, rider import, race information, schedule
  configuration, map, and all related dialogs and editing forms.
- Screen 10: Account, Team and Invitations.
- Screen 11: Landing, Contact and Legal.

Also: a complete UI inventory (`docs/ui-redesign/INVENTORY.md`) to find any other screen, dialog or component still in
the old design.

Design language: the approved Modern Metallic, using Stitch.

For each screen:
1. Study the existing functionality.
2. Prepare design proposals.
3. Provide a local preview for approval.
4. Preserve Classic.
5. Preserve all existing functionality and business logic.
6. Run regression tests.
7. Update `BACKLOG.md` and `CURRENT_STATE.md` after the screen is completed.

Acceptance: no secondary screen, popup, form or setting is skipped; the Training Simulator picks up the redesigned
screens by reusing the actual application components (no simulator copies).

## TASK-015: Training Simulator, remaining limitations (recorded 2026-12-05)

PENDING. Not blocking rc.27 (owner's decision).
- Not yet tried on real phones.
- No Race TV practice.
- No simulated Audio, Vision, RFID or plugin input (see TASK-009).
- Automatic arrivals run only while a LIVE screen is open (Board does not move by itself).
- Sideways phone: the training bar leaves less room; the keypad's bottom row is already clipped there without it.
- Offline: files are fetched a few seconds after My Races loads (about 1.9 MB); Excel export, map and QR scanner are
  not kept.
- Offline prefetch verified with the local preview server, not yet with the production Nginx.

## TASK-016: Wave start is not atomic (intermittent `wave-overlap` failure) (recorded 2026-12-05)
Owner: keep it in the backlog, investigate the root cause separately, **do not weaken the test**.

**Seen:** CI failures in `tests/wave-overlap.spec.ts` (`:89` on rc.27, `:47` on rc.26); local repeats mostly pass.
The `:89` log: after the start, LIVE of Wave 2 has 0 racing riders.

**Root cause (investigated 2026-12-05):** `startGroup` (`raceMode/StartManager.tsx`) saves the race, then each
category as `running`, and writes the riders last, in separate IndexedDB transactions. The Race page takes "running"
from the categories, so "Finish" appears before the riders are saved. A reload in between keeps the category running
and the riders never start. Reproduced by reloading the moment `wave-act-finish-2` appears: 1 of 4 runs left one
category running, 0 riders racing, no LIVE cards. The `:47` failure on rc.26 was not examined (no log kept).

**Product effect:** the same can happen if the app is closed or reloaded during GO. The window is very short, but
that start group can then not be started again from the Start screen. For a shared race the server may repair it on
catch-up (`WaveStarted` is queued first); not verified.

**Fix (owner approved 2026-12-05, branch `hotfix/atomic-wave-start`, web only):** `raceMode/commitWaveStart.ts` saves
the derived waves, race, categories, riders and the sync queue in one IndexedDB transaction and updates the screen only
after it is saved. A start that cannot be saved now says so and starts nothing. Tests: `atomicStart.test.tsx` (app dies
at every write), `atomicStartSync.test.ts`, `tests/wave-start-atomic.spec.ts`. Release as a separate hotfix, without
the START redesign. Devices that already hold a half-started category are not repaired by this fix.

**Acceptance:** a reload at any moment of GO leaves the start group either not started or fully started; the existing
tests pass unchanged; a test reproduces the interrupted start.

## TASK-017: Finish actions are not atomic (found 2026-12-05 during TASK-016)
`endRace`, the single-category finish (`StartManager.tsx`) and Finish Wave on Live (`heat/[heatId]/page.tsx`) save
categories and riders in separate transactions. An interruption can leave a finished category with riders not closed
out. Not reproduced yet. Acceptance: all or nothing, with tests that interrupt at every write.

## TASK-018: Intermittent `finishRacePending` unit test (found 2026-12-05)
CI run 47542332178 (`b9f87f7`, before TASK-016): "offline: says how many changes are waiting, sends nothing" saw one
extra request. Passes locally. Likely a timer left over from an earlier test in the file; not verified. Do not weaken it.

## TASK-019: Late second GO leaves a refused entry (found 2026-12-05)
Judge B, offline, gives a start that judge A already gave. After reconnect B's `CategoryEdited {heat}` (saving the
derived wave) is refused as `locked`; B's `WaveStarted` changes nothing. Server data is correct; B sees a "not applied"
entry. Existing behaviour, only when waves come from start times.

## TASK-014 scope update (owner, 2026-12-05): complete the whole Modern redesign
Order: (1) publish TASK-016 hotfix; (2) all three START layouts (TASK-012); (3) all remaining screens without further
approval per screen: 06 BOARD; 07 RESULTS and standings; 08 Public Spectator; 09 Race Setup (rider list, categories,
waves, rider import, race information, schedule configuration, map); 10 Account, Team, Invitations; 11 Landing,
Contact, Terms, Privacy. Plus a complete UI inventory (secondary screens, settings, dialogs, filters, forms, popups).
- Design: Stitch + Modern Metallic; mobile, tablet, desktop; Hebrew RTL and English LTR; Light, Dark, Sun.
- Preserve Classic, 100% of functionality, business logic, offline, permissions, sync; the Training Simulator uses the
  new screens automatically. Nothing is removed because a design proposal omits it.
- Functional and visual regression tests per screen. Publish completed screens incrementally (approved), with Linux
  agent instructions; update BACKLOG.md and CURRENT_STATE.md after each release.
- Not in scope: Relay, Vision, Open Plugin SDK.
- At the end: application-wide visual and functional audit confirming every screen is covered.

## TASK-020: Intermittent `rejectedActions` unit test (found 2026-12-05)
"are told apart from real refusals in the same batch": under load the 50 ms send timer fires between the test's two
dispatches, so the second Action lands in its own batch. A test timing issue, not introduced by TASK-016; 1 failure in
about 7 runs. Do not weaken it.
Same file, 2026-12-11: "leave the outbox, are not listed as not applied…" sometimes sees 2 snapshot reads instead of 1,
alone too, with and without the Phase 4 client change.

## TASK-021: Skin choice (Button style) after a reload outside My Races (found 2026-12-05)
The theme was only applied once the side menu had loaded; fixed for the theme with TASK-012. Check whether the button
style ("Pro" skin, `useSkin`) has the same gap. Acceptance: a reload on any screen keeps the chosen preferences.

Owner, 2026-12-05 (later): rc.29 approved after final regression tests; continue with BOARD and all remaining screens
without design approval; **Race TV and Broadcast Studio stay unchanged**; keep functionality, Classic and the simulator;
release completed screens incrementally.

**TASK-014 closed (2026-12-05, 1.2.1-rc.30):** screens 06-11 done through the shared Modern design layer. The owner's
consolidated review feedback becomes new tasks.

## TASK-022: Spectator tests fail in CI between 22:00 and 24:00 UTC (found 2026-12-05)

**Priority:** Low · **Status:** PENDING

22 tests in `share/__tests__/{liveMotion,publicRace2,spectatorPage}.test.tsx` build the race date from the machine's local
day with time 00:00, while the polling window reads it as Asia/Jerusalem. On a UTC machine, once it is the next day in
Israel, the race looks more than 24 h old and polling is closed. Reproduced locally with the clock set to 22:03 UTC
(22 failed); the same commit passed CI after midnight UTC. Test-only: the window rule is as intended.
Acceptance: the tests pass at any hour and time zone, without weakening an assertion.

## TASK-023: Three new LIVE card styles (given and approved by the owner 2026-12-06)

**Priority:** High · **Status:** DONE (published as 1.2.1-rc.31; deployment by the Linux agent pending) · **Release:** 1.2.1-rc.31

Approved from the interactive simulator (`docs/ui-redesign/06-extreme-exploration/live-simulator.html`): **GPT 1 Holo Blue
(`holo`)**, **Stitch Las Vegas Gaming (`vegas`)**, **Stitch Galactic 2200 (`galactic`)**. GPT 2 is NOT included.
Requirements: keep every existing style (Sunlight, Night, Metallic, Original); add the three to the LIVE Cards Style picker;
switch during a race without losing state; persist per judge's device; keep the current default; at least four cards per row
on smartphones; compact LIVE header (at least one row less than rc.30); category colours and every judging indicator kept;
100% of existing behaviour and race logic; the Training Simulator offers the new styles; no further design approval.
Acceptance: targeted functional + responsive tests (390 and 430 px), then the release regression, publish a new release and
write the Linux agent's deployment instructions.

## TASK-024: Holo Blue, Las Vegas Gaming, Galactic 2200 for BOARD and Race TV (given 2026-12-06)

**Priority:** High · **Status:** DONE in 1.2.1-rc.32 (designs approved 2026-12-06; Race TV icon selector + BOARD icons, no judge preference for TV)

Extend the three styles approved in rc.31 (TASK-023) to the BOARD screen and Race TV. Requirements: keep every existing design and
default; add the styles to the existing design selector; independent choice for LIVE Cards, BOARD and Race TV; reuse the rc.31
CSS, fonts, materials, gradients and tokens; adapt for large screens and landscape TVs; keep category colours, rankings, timers,
TOP 3, TOP 5, automatic rotation, ticker and advertising; readable from a distance; no business-logic or race-calculation change;
no needless animation or performance cost. Deliverable now: an interactive preview with simulated race data and a dropdown to
switch designs. Do not deploy before the owner's visual approval.

## TASK-025: Phone in landscape gets the touch-tablet zoom on LIVE (found 2026-12-10, rc.34 check)

**Priority:** Medium · **Status:** PENDING (existing behaviour, not caused by rc.34)

`globals.css` zooms `body` by `--tablet-zoom` (1.75) for `(min-width: 700px) and (pointer: coarse)`. A phone turned to
landscape (e.g. 915×360 CSS px) matches, so LIVE (`100dvh`, which ignores zoom) becomes 630 px tall in a 360 px window: the page
scrolls and the bottom controls go below the screen. Reproduced identically with the pre-rc.34 `100vh` CSS.
Acceptance: on a phone in landscape LIVE fits the window with no page scroll; real tablets keep their zoom; add the landscape case
to `tests/live-viewport.spec.ts`.

## TASK-026: "Install Commissaire" banner covers the keypad's bottom row (found 2026-12-10, rc.34 check)

**Priority:** Medium · **Status:** PENDING (existing behaviour)

In a mobile browser tab (not the installed app) the PWA install banner floats over the bottom of LIVE and hides the keypad's last
row (and the last card row) until it is dismissed. Acceptance: the banner never covers LIVE recording controls (e.g. not shown on
LIVE, or LIVE leaves room for it); dismissing still works; no change in the installed app.

## TASK-027: Results Management — Chief Commissaire corrections audit (given 2026-12-10)

**Priority:** High · **Status:** PENDING

Review the existing implementation and verify that the Chief Commissaire can correct race results before final approval.
Required capabilities:
- Remove an incorrectly registered lap.
- Correct the timestamp of a lap.
- Apply a penalty, including relegation in ranking.
- Automatically recalculate lap counts, times, category rankings and overall rankings where applicable.
- Ensure all affected riders' positions are recalculated correctly.
- Ensure corrections are reflected in RESULTS, LIVE and TV where applicable.
- Verify permissions and correction history.
- Verify that corrections comply with the existing race rules and approval workflow.

Constraints: first review what is already implemented; reuse the existing rules engine and correction mechanisms; do not break
existing functionality, calculations or UI; no screen redesign or unnecessary changes; verify backward compatibility with
existing races; add regression tests for any missing or incorrect behaviour. Report missing functionality, architectural
problems, unclear penalty rules or potential regressions to the owner BEFORE making changes. No publish or deploy without approval.

## TASK-028: Race management improvements (given 2026-12-11)

**Priority:** High · **Status:** IN_PROGRESS · branch `feature/race-management` (from rc.34)

**Rules:** keep it simple and consistent; SCHEDULE is the central race management screen; no overload of buttons, settings or
forms; reuse components, permissions, services and calculations; all languages, RTL, themes, responsive; no new architecture or
dependencies; no full-app audit. Targeted tests per change, full regression once at the end. Separate commits per task.
**Before significant changes to shared permissions, database structure or race logic: short technical proposal for review.**
No merge to `main`, release or deploy without explicit approval.

### Phase 1: existing issues (approved to start)
- RIDERS → export/share a clean rider list (bib, name, category, wave, scheduled start time; no other race information),
  preferably under SHARE; reuse export/sharing.
- STANDINGS: restore the previous display option, keep the card display; no screen redesign.
- Organizer changes report (the warning triangle): added riders, removed riders, DNS riders, changes to rider details and
  categories, scheduled start times, actual start times when available; export + share; clear and compact; extend the existing
  report, no duplicate.
- TEAM: the race creator could not interact with the cards; creator must have full race management access.

### Phase 2: TEAM
- Top: current user's role(s) and a short description of what they may do; creator/admins see management.
- Keep the invitation mechanism (publish, share link e.g. WhatsApp, judge signs in and joins, appears in TEAM). Move or
  consolidate Invite Judges into TEAM. No central judge directory or registration system.
- One simple table: name with email under it; checkbox columns ADMIN (ALL) | VIEWER | START | FINISH | STANDINGS | APPROVE;
  several operational roles per judge; no long permission dialog; compact representation on mobile.
- Meaning: Creator = everything incl. delete; ADMIN = everything but delete; VIEWER alone = read-only; START = attendance,
  start operations, adding riders, relevant rider statuses; FINISH = crossings, laps, finish; STANDINGS = results management and
  corrections; APPROVE = results approval. User-facing groups mapped to the existing technical permissions; ADMIN includes all.
- Creator can make another user ADMIN; admins manage the team and remove officials; creator's ownership protected; no
  privilege escalation; no replacement of the authorization architecture.

### Phase 3: REPORT (new race menu entry)
- Judge entry: date/time and judge automatic; rider name or bib optional; location optional; description. Several entries each.
- Final report (creator / chief commissaire / admin): sees all entries; automatic race data (name, location, date, scheduled and
  actual starts, registered, starters, finishers, participation per wave and category, DNS, DNF, DSQ) from existing results (no
  second statistics engine); general comments, pick which entries to include, final summary; preview, export, share.
  No document editor, disciplinary or incident system.

### Phase 4: integration
- SCHEDULE gives access to Riders, Team, Manage Results, Approve Results, Organizer Changes Report, Race Report, permission
  aware; review existing navigation first, no six new big buttons or duplicate screens. UI consistency; final regression.

### TASK-028 Phase 2 proposal: TEAM permissions (2026-12-11, WAITING for the owner's review)

| Column | Stored role | Change needed |
|---|---|---|
| ADMIN (ALL) | `admin` | Publish and Finish Race are owner-only today (decision 1) |
| VIEWER | `viewer` | none |
| START | `start` + `checkin` (one box, two stored roles) | none |
| FINISH | `counter` | loses `results.update` (becomes STANDINGS); gains Finish Wave / category (`start.update` only today) |
| STANDINGS | `results` | none |
| APPROVE | new `approve` | category and race-wide approval need `approve` or admin (today: counter/results; race-wide owner/admin) |

- Migration 019 (additive): role CHECKs accept `approve`; existing `counter` members and open invitations also get `results` and
  `approve`, so nobody loses a right they have today. Deploy order: migration, API, app.
- Unchanged: authorization architecture, delegation (only the creator appoints, changes or removes an admin), delete and transfer.
- UI: "Your role" card; one table (name, email under it, six checkboxes; wrapping toggles on phones); the existing judge link
  moves into TEAM. Removed from TEAM (server support stays): per-screen override grid, email invitations, contacts/groups.
  Members with custom overrides or wave limits keep them, marked "custom". "Judges can record" turns on with the first role
  assigned by the creator and stays as a small pause switch.
- Decisions: (1) ADMIN may publish and Finish Race? Recommended yes. (2) A judge joining by link starts as VIEWER until
  assigned (as written in 6.3), instead of today's start + counter + checkin? Recommended VIEWER. (3) Drop per-judge wave limits
  from the TEAM screen? Recommended yes.
- Needs Docker Desktop running: permission changes must pass the server DB tests.

**Owner, 2026-12-11:** Phase 1 approved. Phase 2 approved: ADMIN can publish and finish a race; only the creator deletes the
race or appoints/removes admins; judges joining by invitation link start as VIEWER. Decision 3 (wave limits) not answered.
Owner asked to clarify TASK-027 first: they report it implemented and tested on `feature/task-027-results-management`.
That branch was NOT found on this machine (branches, worktrees, stashes, reflog, orphaned commits, old clone, session logs)
or on GitHub. Do not recreate it; wait for the owner to locate it.

### TASK-028 Phase 2: built (2026-12-11), server database tests NOT RUN

- Decision 3 approved: wave limits stay in force, not edited in the TEAM table.
- Migration `server/sql/019-team-roles.sql`; apply together with the API, then the app. Server release before web.
- Outstanding: run the server DB tests (`cd server && npm run test:db`; new `test/db/team-roles.test.ts`, updated
  `podium-approval`, `judge-checkin-sync`, `helpers`, `schema`). Docker Desktop would not start on 2026-12-11.
- Outstanding: `tests/multiuser.spec.ts` and `tests/event-judges.spec.ts` (gated, need a real stack) still drive the
  removed role-chip invite form; update them to `judge-link-create` + the TEAM table before relying on them.
- Removed with the old TEAM form: `InviteJudges.tsx` (RACE screen button) and `inviteAccessReset.test.tsx`
  (tested only that form). Email / directory invitations remain on the server, without a screen.

**Permission integration points with TASK-027 (Results Management):**
1. `results.update` now comes only from `results` (STANDINGS), admin and owner. The finish judge (`counter`) no longer
   has it: no Results correction panel and no `RiderNameCorrected`. `LapCountCorrection` / `StatusCorrection` still
   also accept `live.update` (Live operations).
2. "Chief Commissaire" = owner or admin. Amend = `canManageRace` + `results.update` (`server/src/results/routes.ts`).
3. Approval = `access.approveCategories` / `approveResults` (`canApproveCategory`, `canApproveRaceResults`), no longer
   derived from write permissions. A result change still withdraws approvals.
4. A new correction Action (lap time, penalty) needs its rule in `authorizeAction`, normally `results.update`.
5. Migration number 019 is taken; TASK-027 must use a later one. Likely merge points: `shared/race/access.ts`,
   `roles.ts`, `roles.test.ts`, `approval.test.ts`, `server/src/results/routes.ts`.

### TASK-028 Phase 3 proposal: REPORT storage (2026-12-11, WAITING for the owner's review)

Built already (no storage needed): report figures, `race/[id]/report/raceReport.ts` + test.
- Migration 020, additive, no foreign keys: `race_reports` (id from the device, raceUuid, author id and name, time,
  optional rider and bib, location, text, `included`) and `race_report_final` (one per race: comments, summary, who, when).
- API: add an entry (owner, admin, any judge with a working role); read (own entries; creator and admins all);
  choose entries and save the summary (creator and admins). Server enforced; judging paused = no member writes.
- Offline: entries wait on the phone and are sent later; the device id makes resending safe.
- Screen: REPORT in the race menu (entry form + my entries; creator/admin also the final report with Preview, Share
  CSV and Print through `utils/shareTable.ts`).
- Decisions: (1) "Chief commissaire" = creator or admin (no new role)? Recommended yes. (2) Entries can't be edited or
  deleted after saving (a correction is a new entry)? Recommended yes. (3) Viewers can't add entries? Recommended yes.

### TASK-028 Phase 3: built (2026-12-11)

- Owner: continue without Docker; database tests and full regression wait for final QA (list: `docs/server/testing.md`).
  Built to the Phase 3 proposal with its three recommended defaults (the owner said to continue; not answered one by one).
- REPORT in the race menu; migration `020-race-reports.sql` (apply with 019, before the app); `server/src/races/reports.ts`.
- Local races keep the report on the phone (not carried to the server on upload). The share file is CSV; PDF = Print.
- Remaining: Phase 4 (Schedule navigation, UI consistency, full regression).


### TASK-028 Phase 4: built (2026-12-11); full regression and database tests NOT RUN

Requirements: put TEAM, REPORT and management actions into SCHEDULE, compact, reusing navigation and components;
officials correct their own report entries with audit history; local race reports synchronize when the race is uploaded;
update `tests/multiuser.spec.ts` and `tests/event-judges.spec.ts`; targeted tests only, browser files one at a time;
commit; give local manual-review instructions. No Docker work, full regression, merge, release or deploy; TASK-027 separate.
Approved: creator/admin manage the report; viewers can't add entries.

Built as designed:
- One "Manage" menu in the `HeaderRace` slot on SCHEDULE: Riders (not judge-only), Team, Results, Organizer report
  (`CheckInChanges`, opening on all waves), Report (not viewers). Approve Results stays on Results: a finished race has
  no Schedule screen.
- Corrections: edit unreleased migration 020 (`race_report_versions` holds previous text; `race_reports."editedAt"`),
  idempotent `PUT /reports/:id` with a device `editId`, author only; add the table to `RACE_TABLES` and `REQUIRED_TABLES`.
  Not `race_events`: report text is private to its author and the managers.
- Upload sync: when `publishRaceOnce` links the race, move `commissaire.report.<race>` into the account's queue (adds,
  corrections in order, include ticks, final text), retry from `syncMyRaces` and the Report screen.
- Manual review: `docs/server/testing.md` → "Manual review of TASK-028" (mocked server in the browser).

Open for the owner: a race with a started wave cannot be uploaded (existing rule), so a report written on such a local
race stays on that phone (Share / Print only). `multiuser` and `event-judges` are updated, not run.

## TASK-029: TEAM judge assignment, invitations and history (given 2026-12-11)

Status: proposal written, WAITING for the owner's approval (needs database + authorization changes). Branch feature/race-management,
its own commit. TASK-027 stays separate. No merge, release or deploy without approval.

**Requirements (owner's brief, condensed without dropping any):**
- Keep the approved TEAM table (name + email under it; ADMIN, VIEWER, START, FINISH, STANDINGS, APPROVE). Add only: Add Judges,
  Share Invitation, status indicator, Remove, Judge History (click the name). No permission dialogs, no separate screen.
- Add Judges: (A) existing judges from races the user may manage (search name/email, multi-select, roles before they join; no global
  user directory); (B) manual name + email (no account needed; existing VERIFIED account is associated securely; otherwise pending
  until the judge registers and verifies that email; no duplicate assignments or identities); (C) the existing invitation link,
  unchanged: joiners without an assignment are VIEWER until roles are set.
- Status: RED Pending (assigned, not joined); GREEN Joined (authenticated, joined, initial sync done); GRAY Removed. Text/tooltip too.
  Never "Joined" because an invitation exists or a link was opened. If initial sync can't be confirmed, separate Joined from Synced.
- Activation by link: authenticate/register, verify identity and email, find the pending assignment, activate its roles, sync, update
  status. An unverified email NEVER activates privileges. Reuse existing auth/invitation/sync. No email delivery service.
- Remove/restore: revoke all operational permissions on the server; old links must not restore revoked access; keep actions, reports,
  audit, historical roles; public viewing unaffected; explicit reassignment by a manager restores; keep owner/admin-management rules;
  review offline devices and queued actions (server enforces current permissions).
- Judge history (click name): race name, date, location, roles, invitation date, join date, status; history of role assignments,
  changes, joins, removal/restoration, actual judging activity (from audit), and the admin responsible. Distinguish Invited / Joined /
  Participated / Removed (an invitation is not participation). Survives removal. Only what the requester may see.
- Future-ready: one canonical user identity (immutable user id; verified email only matches pending invitations); no per-organizer
  copies; pending invitations separate from identities until claimed; review the schema before adding tables; discovery service
  scope extendable from individually managed races to organization-managed races; document integration points (architecture docs + backlog).
- Out of scope: organization management/UI, global judge directory, cross-organization sharing, certification, billing, email delivery,
  separate judge admin app.
- Security: preserve existing members/permissions, client AND server enforcement, no escalation, no duplicate memberships, no leak of
  judge emails/history, offline-first kept; TEAM, REPORT, SCHEDULE, LIVE, RESULTS keep working.
- Tests: targeted only; cover existing-judge add, unregistered manual add, verified-email matching, duplicates, preassigned role
  activation, joined/synced status, removal/restoration, history preserved, unauthorized access / escalation, old links. Browser
  files one at a time. Document DB tests that can't run (Docker). Isolated local review environment at the end; report decisions,
  limitations, pending tests.

### TASK-029 status (2026-12-11, stopped at the usage limit; shipped in release candidate rc.35, NOT fully tested)
Owner approved A, B, C, D. Synced = the member's own device reported its cursor (`POST /sync` -> `sync_cursors`) after access started.
**Built (server, migration 021):** `members/judges.ts` (POST /races/:id/assignments, PATCH /assignments/:id, POST /members/:uid/restore,
GET /members/:uid/history, GET /me/judges), `members/claim.ts`, GET /members adds `pending` + `synced` + `activatedAt`,
accept(): prepared roles on the open link (verified email or user id only), removed judges cannot return through links or older invitations,
removal cancels waiting assignments. Tests written: `server/test/judge-claim.test.ts` (passes), `server/test/db/judge-assignments.test.ts` (NOT run).
**NOT built (client):** Add Judges sheet (Existing / Manual / Link), status chips (Pending red, Joined amber, Synced green, Removed gray), Restore button,
pending rows in the table, judge history sheet, Share Invitation per pending judge, Hebrew strings, `liveClient.team` methods, browser tests, review environment,
architecture doc update. Nothing in the app calls the new endpoints yet.

### TASK-029 technical proposal (2026-12-11)

**Findings in the existing code (focused review):**
- Identity: `users.id` is the canonical id; `user_identities` holds emails with `emailVerified` (Google = verified; password sign-up =
  NOT verified until the existing emailed-code / password-reset flow). Nothing to add for identity.
- Membership: `race_members` (one row per race+user, UNIQUE, `revokedAt`). Pending people already exist as `invitations` rows with
  `email` / `userId`, roles, permissions, expiry, creator; email invitations are accepted only by a verified matching account.
  The TEAM screen stopped offering them (links only), the server still supports them.
- Audit: `race_events` already stores every membership change (`MemberChanged`: who, roles, `null` = removed; actor in `userId`),
  plus `RaceAdmin` invitation events. This is the role/removal history. Actual judging = applied actions per `userId` in `race_events`.
- Offline/removal: `processActions` checks the CURRENT membership when queued actions arrive: revoked → refused `not_member`, listed
  as "not applied" on the device (already covered by event-judges). No change needed.
- Organizations (012): `accounts`, `account_members` (role `judge` = pool, grants no race access), `races.accountId` already exist.
- **Gap that needs a decision:** in `accept()` a removed member who opens ANY link is re-inserted (`ON CONFLICT … "revokedAt" = NULL`),
  i.e. old links restore revoked access today. The brief forbids it.

**Proposed design (small, reuse first):**
1. *Pending assignment = an existing `invitations` row* (email set, optional `userId` when the email matches a verified account,
   roles/permissions preset). Migration 021, additive only: `invitations."displayName"` (text, the name typed by the manager); partial
   unique index (race, email) for open email assignments (no duplicates); `race_members."firstSnapshotAt"` (when the server first served
   this member the race snapshot). No new identity table, no copy of a judge per organizer.
2. *Add Judges* (server): `POST /races/:uuid/assignments` {people:[{userId} | {name,email}], roles, permissions?}. Needs team.update and the
   existing `delegationError` (only the owner assigns admin). Same answer whether or not an account exists for the email (no account
   enumeration). A person already a member → no duplicate (roles updated through the normal PATCH); a REMOVED member → explicit restore
   with the given roles (audited `MemberChanged`).
3. *Existing judges*: `GET /me/judges?q=` = members (name, email, last roles) of races the requester manages, found through ONE function
   `managedRaceUuids(requester)` (today: owner or admin with team.update; later it also unions races of organizations the requester
   manages via `races.accountId` + `account_members`). Never a global directory; emails only of people from those races.
4. *Activation*: `POST /invitations/:token/accept` (the existing link). After the normal open-link rules, look for an open assignment of this
   race whose email is one of the user's VERIFIED identities (or whose `userId` is the user) → activate those roles instead of viewer,
   mark the assignment used, audit it. Unverified email → viewer only + the existing "verify your email" message. Judges who register by
   password must verify through the existing code flow or use Google; no email service is added.
5. *Removed stays removed*: `accept()` refuses to re-activate a revoked member through a link (they stay removed until a manager restores
   them); pending assignments for a removed person are cancelled. Server-side, covers old links.
6. *Status* (TEAM table, text + colour + tooltip): **Pending** (red: assignment, no membership) · **Joined** (amber: member, snapshot not yet
   served) · **Synced** (green: `firstSnapshotAt` set = the server delivered the initial data; it cannot know the phone stored it) ·
   **Removed** (gray). I propose Joined/Synced as two states because the server can't confirm what the phone applied; you said to
   separate them if so. Opening a link alone never changes a status.
7. *History* (click the name): `GET /races/:uuid/members/:userId/history` returning, only for races the requester manages: race, date,
   location, roles now, invited (invitation created), joined (`race_members.createdAt`), status, count of applied actions
   (Participated = ≥1), and the timeline from `MemberChanged` / `RaceAdmin` events with the acting administrator. No new history table.
8. *UI*: only in TEAM — Add Judges (one sheet, three tabs: Existing · Manual · Link, where Link is today's JudgeInvite unchanged),
   Share Invitation on each pending row (shares the same race link), status chip, remove (existing, plus Restore on removed rows),
   history sheet. The role table keeps its design.
9. *Future organization hooks (documented, not built)*: `managedRaceUuids` is the single access-scope seam; assignments key on user id /
   verified email, never on an organizer; `account_members` role `judge` becomes the shared pool source for "Existing judges";
   history is already per user id and filtered by the same scope function.

**Decisions I need from you:**
- A. OK to change `accept()` so a removed member can't come back through a link (changes existing behaviour; required by the brief)?
- B. OK with four states (Pending · Joined · Synced · Removed) instead of three, for the reason in item 6?
- C. OK that a pending judge who registers with a password must first verify the email (existing code flow) or sign in with Google;
  otherwise they stay viewers? (The alternative, trusting unverified emails, would let anyone claim a role by typing the address.)
- D. Migration 021 is additive (1 column on invitations, 1 on race_members, 1 index); database tests can't run here (Docker) and go in
  `docs/server/testing.md` like 019/020.

Implementation touches: `server/sql/021-…sql`, `server/src/members/routes.ts`, a new `server/src/members/judges.ts`,
`races/routes.ts` (snapshot stamp), client `live/TeamTable.tsx`, new `live/AddJudges.tsx`, `live/JudgeHistory.tsx`, `liveClient.ts` team API.

## TASK-031: Phase A — Pilot Readiness (given 2026-12-15) — IN_PROGRESS, priority HIGH
Rules: minimum change, reuse existing code/APIs/permissions, additive DB only (ask before significant DB/architecture change), targeted tests only, one commit per sub-task, no merge/publish/deploy without approval, no sub-agents. Out of scope: TASK-027, org management, analytics, new race rules, TV Connect redesign.
1. Children's privacy — category settings `Children's Category` (off) and `Show Full Name Publicly` (off for children's). Judges see full names; public results/TV/API/history/exports show `D. Cohen`; per-rider "hide name publicly" (bib only); never expose DOB/email/phone; original data preserved; old races work unchanged. Server-side tests required.
2. Official results — public results + TV show: LIVE — Unofficial / Awaiting Approval / Official Results / Provisional Results (after modification of an approved result). Reuse approval + APPROVE permission; no new states/logic; DSQ/DNF/DNS unchanged.
3. Print Race QR — SCHEDULE Manage menu; A4 page: COMMISSAIRE branding, race name+date, large QR, existing public URL. Reuse QR/print.
4. Connection/sync indicators — connected, offline, pending count, synchronizing, errors (never "synced" if rejected); last successful update time on public results/TV; keep last results offline; keep TV Connect zero-traffic rule; sync engine untouched.
5. Race Readiness — compact check from SCHEDULE: riders, categories, waves, settings, judges, sync, public results; warnings only, never blocking.
6. Small fixes — "Commissire" typo; verify footer version; verify offline CSV export.
Status (2026-12-15): ALL SIX DONE, released in rc.40. Pending: migration 022 database validation (Linux agent, on a copy of production), real-device visual check of hidden-rider rows.

## TASK-032: Clearer publishing / scan / TV icons (given 2026-12-16) — IN_PROGRESS, priority MEDIUM
Owner: the cloud icon did not read as publishing; the TV icon on the public results page was very small and did not look
like TV mode. **Include in the next release** (no release of its own). Built, on `main`:
Info tab server button = share icon; Connect to TV / Scan QR = scan-QR icon; public page "TV mode" and "Watch on TV"
are labelled pill buttons. Type check, related tests and public page tests pass. Not checked in a browser yet.
Acceptance: visible in the next release notes; owner sees the buttons on a phone. DONE once released.

## TASK-033: Legal, Terms and Privacy update (given 2026-12-16) — IN_PROGRESS, priority HIGH
Owner request: review and update Terms, Privacy Policy, disclaimer, participant privacy / minors / publication
responsibility, and versioned acceptance. **All texts are drafts: nothing is published or activated without the owner's
approval and a qualified Israeli attorney.** Drafts and notes are kept outside git (`docs/legal-private/`, the
repository is public). Built and switched off (`LEGAL_ACCEPTANCE_ENABLED`): migration 024, acceptance API,
publication confirmation, sign-up checkbox, renewal window. Open: owner review, attorney review, activation steps.

## TASK-034: COMMISSAIRE VISION — start camera POC (given 2026-12-16) — BLOCKED on the owner's evaluation, priority HIGH
Branch `feature/camera`. **Phase 0:** check the repository, isolated branch, BMAD/harness review, regression baseline,
review BIB resolver / race engine / AUTO LIVE / entitlements, define plugin boundaries and removal.
**Phase 1:** Android Chrome live camera, portrait and landscape, fixed 80% x 30% zone with a reference line, optional
zoom, local OCR in Web Workers (evaluate PaddleOCR and alternatives), several numbers at once, 2-4 digits, temporal
tracking and duplicate prevention, local evidence frames, wake lock; show last BIB, confidence, FPS, history, errors.
**Test harness:** images, video files, live camera, expected manifests, precision/recall, latency, duplicates; plates
from front-left, front-right, rear-left, rear-right. First physical test: phone filming a race video on a monitor.
**Constraints:** disposable plugin, no separate application, no AI server or cloud video, no mandatory calibration,
no unnecessary core change, hidden from unauthorized users, lazy dependencies, manual and voice input unchanged.
**Exit gate:** working POC, repeatable harness, phone instructions, actual results, limitations, regression results,
changes outside the plugin. **No race integration, cloud images or deployment before the owner evaluates the results.**
**Dependencies:** none. **Documents:** `plugins/vision/README.md`, `docs/PHONE-TEST.md`, `docs/RESULTS.md` there.
**Status (2026-12-17):** built and tested on the PC. Not tested on a phone. Later additions (owner, same task): numeric-only
model, real-footage benchmark from `Temp-video` (never committed), crossing order/timing with front-wheel point, per-video
reference data, best-frame versus automatic attribution. Done in the worktree, uncommitted; report in
`plugins/vision/docs/results/real-footage.md`. Waiting: owner review of 14 flagged plate numbers, phone test, footage with a
visible finish line and group finishes.
**Update 2026-12-17 (later):** independent QA of Strategy F done (caveats added); per-rider registration analysis; start-list rules tested
(no guessing; lower read counts rejected); perspective experiment (10 to 12 of 21); fair control: a single 3072 px pass equals two tiles, so tiling is a resolution effect;
order/timestamp contract test; GPT/Gemini benchmark prepared as a DRY RUN (upload needs the owner's approval); plate-detector plan, licence register and
split guard (`plugins/vision/docs/PLATE-DETECTOR-PLAN.md`). Android HTTPS harness left running for the owner's tests. Still waiting on the owner: upload approval,
detector/data decision, two window artefacts to confirm, 14 uncertain plates, finish-line footage, phone test.

## TASK-035: COMMISSAIRE VISION Track B — product module (given 2026-12-17) — PENDING, priority HIGH
VISION is a complete commercial and operational module, not an OCR experiment. Two tracks: **A** engine research (TASK-034),
**B** administration, licensing, UX and integration (this task). Full requirements and sub-items B-01 to B-16:
`plugins/vision/docs/VISION-REQUIREMENTS.md` (worktree `race-pwa-vision`, branch `feature/camera`).
**Administration/licensing:** reuse Admin Management; only the owner's verified admin can activate at first; later per-customer
licence; max concurrent cameras by licence; server-side authorisation and enforcement; race manager permissions; evidence
storage and retention settings. **Race modes:** COMMISSAIRE ONLY, CAMERA ONLY, HYBRID (first valid registration wins; the race
engine stays the single source of truth). **Cameras:** several independent phones, automatic names and unique device IDs,
optional position, editable names, heartbeat and health, green/amber/red, automatic start/stop by race state, overlapping waves.
**Operation:** source indicator in results, local evidence, offline queue, reconnect sync, judge-vs-camera accuracy report,
crossing order independent of OCR completion order, future unattended single-camera races.
**Audio feedback (optional, engine-independent):** short beep per validated crossing; optional distinct sound for uncertain
recognition; optional camera failure/disconnect alert; no sound for duplicates; per-camera enable and volume; offline locally
generated tones; handle browser audio activation during camera setup; never blocks the recognition pipeline; in HYBRID the camera
sound plays even when a judge registered first.
**Architecture:** isolated removable plugin, no duplicated race logic, no mandatory external AI server, disabled by default,
no impact on existing customers, Terms of Use and Privacy requirements updated (with TASK-033, never switched on unapproved).
**Gate:** no production integration until the Track A results are reviewed and approved. **Dependencies:** TASK-034, TASK-033, admin module.
**Added 2026-12-17 (same task):** licence register for models/libraries/datasets (B-17) and capture-timestamp contract end to end (B-18); requirements file updated.

## TASK-036: COMMISSAIRE VISION BETA (given 2026-12-17) — IN_PROGRESS, priority HIGH
Direction change: an integrated, feature-gated BETA for a real race in about 2-3 weeks. **Trial = COMMISSAIRE ONLY with cameras in shadow mode;
official results never change.** Plan, slices and schedule: `plugins/vision/docs/BETA-PLAN.md` (worktree `race-pwa-vision`, branch `feature/camera`).
Requirements kept: admin reuse (owner only, off for others, camera limits prepared); real start list and race state, waves; COMMISSAIRE ONLY / CAMERA ONLY /
HYBRID (the last two disabled in the trial); front and rear phones, automatic names and ids, heartbeat and health, offline sync; two models per camera on
identical frames, separate results, capture never slowed (deferred mode); camera UX (blue rider, yellow plate, green validated, BIB label, black-and-white
adjustable line, live list, beep, source indicators, evidence); **evidence for every detected crossing** (original frame and time, best number frame, camera
and track id, both models' results and confidence; local by default, optional upload, export, limits and retention; never delaying detection);
**Strategy G** front/rear workflows (a late number never changes the crossing time); field-trial reports (judges vs cameras vs models, front vs rear vs combined,
RFID import, missed, wrong, duplicates, order, timing, original timestamps, export); safety (shadow isolation, removable, no mandatory AI server, privacy).
**Built so far (plugin, uncommitted):** S0 overlay and list, S1 crossing evidence with limits and ZIP export, S2 camera identity and Strategy G logic. **Not done:** S3-S9.
**Gate:** no merge, push or deploy without the owner's approval; touching the server/shared code (S3+) starts on the owner's go-ahead.
TASK-036 additions (2026-12-17): (1) multi-dimensional confidence engine BIB/CROSSING/POSITION with Harvey-ball icons, judge Evidence Viewer, statistics in reports;
(2) evidence simplified to local-first on demand: one photo per crossing on the front evidence phone, 7-day local retention, no automatic upload, no server storage,
temporary transfer on judge request, "Evidence currently unavailable" when offline. Details: `plugins/vision/docs/VISION-REQUIREMENTS.md` sections 11-12. Engine built in the plugin; the rest pending.
TASK-036 status 2026-12-17: phases 1-5 built on branch `feature/vision-beta` (see BETA-PLAN). BLOCKED items: run the database tests (needs a working Docker Desktop or another `*_test` database);
phone test of two models and of the server link; menu entry to the VISION page; RFID import and report export UI; automatic wave handling in the camera UI; CAMERA_ONLY / HYBRID (post-trial).

## TASK-037: Share = new graphical invitation by default (given 2026-12-18) — PENDING, priority MEDIUM
Owner's words: when I click Share on an existing ride, automatically generate and share the invitation in the new graphical format.
The same ride, the same data, the same registration link, just the new invitation design. Make the new format the default sharing
option. No need to recreate or edit the ride. "Please deploy."
Acceptance: Share on an existing race produces the graphical invitation with no edit/re-create step; same race data and same
registration link as today; new format is the default share option. Open questions: "ride" is assumed to mean race; the "new graphical
format" design is not in this repo (needs the artwork/spec); deploy goes through the normal release + Linux agent, not from this machine.

## TASK-038: VISION COLLECT (given 2026-12-23) — IN_PROGRESS, priority HIGH
Owner's specification: an isolated, removable plugin that collects real race images, associates them with judge-recorded
crossings and builds a dataset for later external training. Not recognition, not a judge replacement, not training.
Branch `feature/vision-collect`; documents `docs/vision-collect/`.
**Requirements:** reuse sign-in, race selection, permissions, sync, waves, judge events, platform admin; read-only race
access, no race database from the phone, no second engine or auth. LIVE plugin menu VOICE / VISION / VISION COLLECT,
extensible, only authorised ones. Private beta: only the verified Google account mictavim@gmail.com; up to four phones on
that account at once with their own ids; disabled by default. UX: preview at once, four position quadrants, GO, then follow
the race unattended; portrait and landscape. Rolling buffer (500 ms, 60 s, 10 before, 5 after, JPEG; configurable); nothing
stored before start / after finish; original judge timestamps with clock offset; multiple judges/riders/waves, duplicates,
late, cancelled and corrected events; START LOOP rules. Labels are candidates (AUTO_LABELLED, VERIFIED, AMBIGUOUS,
CORRECTED, REJECTED); originals preserved. Versioned portable dataset, images stored once, JSONL manifests, no unneeded
personal data. Offline capture, bounded fallback, gaps visible. Throttled, resumable, idempotent, checksummed upload;
delete local only after confirmation; images not in the database. Minimal private dataset view, export, delete, retention,
server-side authorisation. Performance targets for hours, hundreds of riders, tens of thousands of images. Focused tests,
one full regression before release, independent QA, field-trial preparation. Deliverables: design, implementation plan,
dataset spec, field test. Do not deploy unfinished or unauthorised functionality.
**Open:** real phone trial and measurements (battery, heat, memory, clock accuracy); consent/Terms for training pictures
(minors); the app has no START LOOP concept, so none is applied; release and deployment.
**Added 2026-12-23:** document the future context-aware identification architecture (race context and eligible bibs, lap
history and minimum interval, tracking, visual signatures, multi-camera and temporal fusion, group crossings, separate identity /
crossing / position confidence) and make today's dataset support it; keep raw, inferred and verified apart; never force an
identification from OCR resemblance; no facial recognition; no fusion engine or training now. Done: `VISION-FUTURE-ARCHITECTURE.md`.

## TASK-039 to TASK-042: brand and UI/UX upgrade (given 2026-12-29)

Constraints for all: no database, API, business-logic, permission, timing, ranking, judging, VISION or VISION COLLECT changes; no new dependencies; one isolated commit and rollback per task; no production deployment or merge without the owner's approval. Two more requests precede the next release.
**039:** use the kit assets unchanged (full logo, transparent logo, compact icon, favicon, PWA icons) on sign-in, headers, admin, public results, Race Board / TV Connect, splash, print and invitations; existing installs must update without reinstall or sign-in; report missing assets.
**040:** larger, brighter cards with a landscape hero image (Wolt as UX reference, no Wolt branding), name/date/location/discipline/status hierarchy, all actions and permissions kept, mobile first; image strategy for Road, MTB/XC/XCO, Gravel, later disciplines and custom images, graceful fallback; no upload or database change; no third-party photos with unclear licensing, sponsor logos or watermarks.
**041:** the Schedule tab inside Race setup (not the main-menu Schedule, which stays unchanged) takes its hierarchy, timeline, typography and grouping; every editing capability, validation and save behaviour kept.
**042:** palette Navy #0A2C6B, Blue #0085CF, Red #E51B23, Yellow #FFD500, Green #009F45, kept distinct from operational colours; WCAG AA; light, dark and outdoor high contrast.
**Workflow:** investigation, then standalone interactive HTML/CSS prototypes (phone and desktop) with the current design beside the alternatives; the owner may reject, combine or ask for changes; STOP until approved.

## TASK-043: PWA "Update now" does nothing (given 2026-12-29) — DONE locally (a73d4e2), not deployed; Android/iOS to test, priority HIGH
- Root cause reported 2026-12-29; code change waits for the owner's approval. Separate commit.
- UX: click → "Updating…" spinner → new worker activates → automatic reload → banner gone; failure → clear error + retry.
- Never delete IndexedDB/localStorage; keep sign-in and downloaded races; protect race sessions and unsynced camera
  images; never interrupt VISION / VISION COLLECT. Test Chrome, Android PWA, iOS PWA, upgrade rc.46 → rc.47.
- Found with it: unhashed static files (translations) are carried into each new cache and never refresh.

## TASK-044: UI improvements — prototypes first, approval before implementation (given 2026-12-29) — IN_PROGRESS, priority MEDIUM
- Owner-only / experimental menu items: accent colour + icon or label; same gating; readable in all themes.
- Preferences collapsible (chevron), closed by default, state remembered; race controls never inside it.
- Catalog grouping None | Year | Month | Discipline | Race name: vertical headings, one horizontal row each, newest
  first (leftmost in English, mirrored in Hebrew), See All per group, swipe + desktop arrows, no tap on swipe,
  no page overflow, light image loading; current race stays on top; search, filters, favourites, downloads, menu kept.
- Display options only inside the filter popup: vertical (default, newest on top) | grouped; grouping and sort order;
  apply at once; account-specific localStorage keys; survive reload/restart/update; Reset to Default; bad values ignored.
- Include the pending Schedule redesign (TASK-041) in the review. No API, database, race logic, permission or camera
  changes. Each change independently reversible. No deployment during the camera testing phase.

## Next release plan (owner summary, 2026-12-29, baseline rc.47)
Order: baseline check → PWA update bug → prototypes (Schedule first) → owner approval → local implementation →
tests → rollback notes. No deployment without explicit approval. One reversible commit per task.
- TASK-041 Schedule (HIGHEST): prototype ready, `docs/design/2026-12-29-schedule/`.
- TASK-043 PWA update: root cause reported, fix not started.
- TASK-045 Full approved logo (header, sign-in, welcome, loading screen; icon only for favicon / app icon):
  mock-ups ready, `docs/design/2026-12-29-logo/`.
- TASK-044 Catalog five display modes (All, year, month, discipline, race name), collapsible Preferences, private
  item accent: prototype ready, `docs/design/2026-12-29-catalog/`.
- Review page: `docs/design/2026-12-29-review/index.html`. Brand colours must not replace status / warning colours.

## TASK-046: Swipe between race setup tabs (given 2026-12-29) — PENDING approval, priority MEDIUM
- Swipe left/right between Schedule, Categories, Riders, Map, Info and other tabs; headers stay clickable; indicator
  follows and the tab bar scrolls to it; light transition; Hebrew RTL and English LTR; history behaviour unchanged.
- No accidental switch while editing forms, scrolling tables, using the map or other horizontal controls; unsaved
  changes kept; no new dependencies. Own reversible commit; approval before implementation.

## TASK-047: Race INFO as an event page (given 2026-12-29) — three alternatives first, priority MEDIUM
- View mode only: cinematic hero, name, date, place, discipline, status, organised sections (no technical tables),
  brand colours subtly. Every existing field shown, nothing invented. Edit mode, validation, saving unchanged.
- Operational buttons (Finish, Export, Edit, Race Log, Reports, others) at the bottom, visually separate, same
  permissions and confirmations. Mobile first, desktop, Light/Dark/High Contrast, sunlight, RTL/LTR, offline images.
  No API or database change. Own reversible commit; approval before implementation.

## 1.2.1-rc.48 (2026-12-29): TASK-041 to TASK-047 approved and implemented
Owner approved implementation and production deployment of the eight items. This supersedes the "prototypes first /
waiting for approval" notes in the task sections above. Details: docs/CURRENT_STATE.md.

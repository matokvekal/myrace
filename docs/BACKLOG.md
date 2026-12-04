# Commissaire: task backlog

Rules: `CLAUDE.md` → "Task workflow". Status: PENDING · IN_PROGRESS · DONE · BLOCKED. Priority: HIGH · MEDIUM · LOW
(assigned by Claude when the owner gives none). A PENDING task is started only with the owner's approval.
Current progress: [CURRENT_STATE.md](CURRENT_STATE.md). Older single-task note: `backlog/approve-results.md`.

| ID | Task | Priority | Status |
|---|---|---|---|
| TASK-001 | Approved UI redesign: Race Portal B (Metallic Edition) + Side Menu A | HIGH | DONE |
| TASK-002 | Project cleanup and documentation governance | MEDIUM | PENDING |
| TASK-003 | Modern design for the remaining screens, one at a time | HIGH | IN_PROGRESS |
| TASK-004 | Broadcast Studio: non-critical follow-ups (released in 1.2.1-rc.22) | LOW | PENDING |
| TASK-005 | My Races Modern: production feedback and design-fidelity audit | HIGH | DONE |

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


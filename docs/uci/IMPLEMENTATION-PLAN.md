# UCI 80% / LAPPED rules — final implementation plan (for approval; nothing implemented)

Baseline: `1.2.1-rc.8`, branch `fix/approved-results-visibility`, commit `35d5c36`.
Status: **proposal.** No production code is changed until this plan AND the baseline are approved.

## 1. Product decisions in force

| Item | Decision |
|---|---|
| Rule scope | Per category: two independent checkboxes, "Enable 80% Rule", "Enable Lapped Rule", default off |
| Alerts | Detection only. Nothing is removed automatically; the commissaire confirms in the double-tap menu |
| Data model | Removal stored separately from the rider's status (`removedRule`, `removedAt`, `removedLaps`); never DNF |
| D1–D6 | As approved (80% = gap to the category leader ≥ 80% of the leader's first lap, checked at the rider's lap crossing; final-lap exception for the 80% rule only; lapped = leader's crossing of lap j+1 precedes the rider's crossing of lap j; laps down = category laps − laps at removal) |
| **D7 (product policy, not a claim of verified UCI interpretation)** | See §3 |
| UCI points | Out of scope |

## 2. Feature isolation: five independent deliveries, each behind its own gate

| # | Delivery | Can ship without the others? |
|---|---|---|
| F1 | Category flags + migration 016 + data fields (no behaviour yet) | yes — nothing reads them |
| F2 | Classification module (versioned) + removal action + engine/derive support | needs F1 |
| F3 | Detection alerts + Live badge/flash + double-tap removal/reinstate | needs F2 |
| F4 | Results surfaces: judge Results, spectator RESULTS/LIVE, TV, export, approvals/signatures | needs F2 |
| F5 | Contextual help modals (two UCI rules) | independent (pure UI + a content file) |

After each delivery: full regression suite, review of every modified file, independent QA review. After all five: combined integration run.

## 3. D7 classification policy (as decided)

For a category that has at least one removed rider (rule flags on or off does not matter once a removal exists):

1. **Normal finishers keep their existing order**, exactly as computed today (laps desc, then earlier arrival, missing times last).
2. **Removed riders (80% or LAPPED) come after every normal finisher**, in this order:
   1. completed laps, descending;
   2. equal laps: **later removal ranks higher** (`removedAt` descending);
   3. final tie-break: action sequence number (`seq`) descending (later event ranks higher), so the order is always deterministic.
3. **DNF, DNS, DSQ** keep their existing behaviour (unclassified, after the classified riders).
4. A category with **no removed rider** takes the existing code path untouched: identical output, proven by the 1,000-scenario differential and golden tests (already in the repo, never regenerated).

Consequences to be aware of (they follow directly from the policy; flagged so nobody is surprised):

- A normal finisher who finished one lap down still ranks **above** a removed rider who completed more laps.
- Among removed riders, a rider removed *earlier* with more laps still ranks above one removed later with fewer laps (laps first).
- The official UCI text lists pulled riders "in the order in which they are pulled out of the race". The policy differs on ties (later removal ranks higher). The help modal and the results footnote therefore show the UCI article text and the Commissaire policy as **two clearly separated blocks**.

### Worked example (5-lap category; `L` = laps completed at removal)

| Position | Bib | Situation | L | Removed at / seq | Why here |
|---|---|---|---|---|---|
| 1 | 101 | finished | 5 | — | normal finishers keep the existing order |
| 2 | 102 | finished | 5 | — | |
| 3 | 104 | finished one lap down, not removed | 4 | — | a normal finisher always ranks above any removed rider |
| 4 | 105 | removed, 80% | 4 | 10:41 | removed riders: most laps first |
| 5 | 106 | removed, LAPPED | 3 | 10:45 | equal laps → removed later ranks higher |
| 6 | 107 | removed, 80% | 3 | 10:40, seq 90 | equal laps and time → higher event sequence ranks higher |
| 7 | 108 | removed, LAPPED | 3 | 10:40, seq 88 | |
| — | 103 | DNF | 3 | — | unclassified, as today |

The order of keys is the whole policy: **normal finishers → removed riders by laps desc → removedAt desc → seq desc**. 80% and LAPPED removals are ranked together; the rule only labels the result.

## 4. Architecture

```
src/shared/race/classification/
  policy.ts          CLASSIFICATION_POLICY_VERSION = "commissaire-removal-v1"; compareRemoved(a, b) — ONLY this file encodes D7
  rankWithRemovals.ts   applyRemovalClassification(ranked, categoryHasRemovals) — wraps, never edits, the existing comparator
  detection.ts       pure: eightyPercentAlert(...), lappedAlert(...) from crossings (reuses finishPhases for the final-lap exception)
  labels.ts          "80% / -2 LAPS", "LAPPED / -1 LAP" — the one label function used by app, spectator and TV
  __tests__/
```

- The existing `rankRiders` (engine), `calculatePositions` (client), `buildCategoryResults` (Board), `rankLive` (spectator LIVE) and `officialOrder` (RESULTS) each get **one guarded call**: `if (!categoryHasRemovals(cat)) → existing path, byte-identical`. Otherwise the shared module reorders only that category's removed riders.
- **Policies are versioned and frozen.** A future change is a NEW file (`policies/v2.ts`) registered next to `v1.ts`; v1 is never edited. The policy version in force is stamped on the category when its first removal is recorded, and again, immutably, when its results are approved and when the race is finished. Ranking always uses the version stamped on that category, so **approved and signed results keep their original order after the policy changes**; only categories without a stamp use the current default. The version string is part of the signed payload whenever removals exist.
- New action `RiderRemoved { riderUuid, rule: "pct80" | "lapped" | null }` (`null` = reinstate). Permission = the same as `StatusCorrection` (`live.update` or `results.update`). After the race is official it is held back like any other action and enters only through an owner Amend.
- `deriveRider` ignores crossings after `removedAt` **only for riders that carry a removal**; every other rider is untouched.

## 5. Compatibility guarantees

- **Migration 016 is additive:** `categories.rule80`, `categories.ruleLapped` (default false); `riders.removedRule`, `removedAt`, `removedLaps`, `removedSeq`, `removedPolicy` (nullable); `race_events.type` CHECK extended by `RiderRemoved`. No existing row changes. Deploy order: server first.
- **Signatures:** the Finish Race digest appends removal fields **only when they are set**, so every previously signed result verifies exactly as before; a regression test verifies a fixture signed before the feature.
- **Approvals:** the removal fields join the approval fingerprint, so a removal or reinstatement voids only that category's approval.
- **Local races and import/export:** new fields are optional in the IndexedDB shape and in `raceExport` / `raceImport`; an old export imports unchanged.
- **Spectator mobile page:** only the label text appears (through the shared label function); no layout change.

## 6. UI (minimal)

- **Category edit form, "More":** a small "UCI Rules" group with two checkboxes, each with a `?` button (does not toggle the checkbox, works while the rule is off).
- **Live card:** a small `80%` or `LAPPED` badge plus a short, finite highlight (the app forbids infinite animations on Live cards); a time-based alert gets its own tick; new props are added to `sameCardProps`. Rules off → the card is unchanged.
- **Double-tap menu (`RiderLiveModal`):** `80%` and `LAPPED` buttons beside DSQ / DNS / DNF, shown only when that rule is on for the category, plus "Reinstate" for a removed rider. A double tap still records no crossing.
- **Results / Board / spectator / TV:** the removal reason and laps down appear in the existing status cell; no redesign.

## 7. Contextual help modals (F5)

- Content lives in ONE file: `src/app/config/uciRulesHelp.ts` (rule name, article numbers 4.2.063–4.2.065, official-text summary, regulation version "UCI MTB Regulations, 1 Jan 2026" and effective date, link to the official PDF, how Commissaire detects, how the judge confirms, the Commissaire classification policy, the final-lap exception).
- Two visibly separate blocks in each modal: **"Official UCI regulation"** and **"Commissaire classification policy (not an official UCI interpretation)"**.
- The app has no generic modal component (only `DeleteConfirmModal`, `CategoryModal`, `StatusModal`, each purpose-specific). The plan reuses the overlay and card styles of `DeleteConfirmModal` through a thin `InfoModal` wrapper. **This is one new UI primitive; it needs your approval.**
- English first; strings are kept in the config file so RTL/translation can be added later.

## 8. Test plan

| Layer | Tests |
|---|---|
| Regression guards (exist) | 1,000-scenario differential + golden digests on all 5 paths; never regenerated; must stay identical for categories without removals, with rules on or off |
| Unit | `compareRemoved` (laps desc / removedAt desc / seq desc, equal everything), 80% threshold + boundary + final-lap exception, lapped detection + false positives (missed tap, extra leader tap, group laps, removed leader), laps-down calculation, labels, `deriveRider` cut-off after removal |
| New differential | seeded scenarios WITH removals: all five paths agree on one order; removed always after finishers; DNF/DNS/DSQ unchanged |
| Integration (server) | `RiderRemoved` authorization / scope / held-back after official, idempotency, undo/reinstate, Finish Wave and Finish Race leave removals alone, amend |
| Database | migration 016 on an existing populated DB, defaults, CHECK list, schema check, catalog test in `model.test.ts` |
| Signatures / approvals | a result signed before the feature still verifies; removal voids only its category's approval; correction after approval |
| Component | category form (checkboxes, help buttons don't toggle, help works while off), Live card (badge, finite flash, tick, `sameCardProps`), double-tap menu (buttons only when rule on, reinstate), single tap = one crossing, double tap = none, help modal content/links/separation |
| Playwright | the six scenarios of the spec (rules off; 80% race; LAPPED race; mixed categories in one wave; removal → reinstatement; removal → approval → correction), plus spectator/TV output |
| Performance | no per-second re-render on Live; ranking time on 5,000 riders unchanged for categories without removals |
| Offline / sync | removal made offline delivered once; reconnect; rejected action visible |

## 9. Order of work

F1 → F2 → F4 → F3 → F5, each followed by: full regression suite, modified-file review, independent QA review, written report. Combined integration run at the end. No merge or deploy without explicit approval.

# Race TV — architecture proposal (for approval, nothing implemented)

Baseline: `1.2.1-rc.8`, branch `fix/approved-results-visibility`, commit `35d5c36`.
Status: **proposal**. No production code changes until approved. Module stays inside `src/app/share/broadcast/`.

## 1. Goals and hard constraints

- A broadcast-style, fully automatic, 16:9 TV display: never empty, never needs a click, recovers from network loss.
- A future UI specialist can redesign the **whole look** (theme, layout, animations, sponsor positions, scenes) **without touching** the race engine, ranking logic, the judge UI or the regular mobile spectator page.
- Reuse what exists. No second copy of race calculations or ranking.
- Not in scope: an advertising management system, a dynamic/external plugin loader, server changes.

## 2. What exists today (`share/broadcast/`, ~1,380 lines)

| Piece | File | Role |
|---|---|---|
| Entry | `SharePage.tsx` | `/share/:token?view=tv[&tab=race\|results\|live]` mounts `BroadcastView` with data from `usePublicRaceFeed` |
| Shell | `BroadcastView.tsx` | picks ONE of 3 views by `tab`; hover controls (tabs, fullscreen, exit); wake lock; Esc exits |
| Views | `BroadcastRace.tsx`, `BroadcastLeaderboard.tsx` (`BroadcastLive`), `BroadcastResults.tsx` | overview + schedule, live board, results/podiums |
| Chrome | `BroadcastHeader.tsx`, `BroadcastPagination.tsx` (`BroadcastFooter`, `chunk`) | logo/status/clock; page dots, timer, freshness |
| Hooks | `useBroadcast.ts`, `paging.ts` | `useFitRows`, `usePager` (10 s), `useWakeLock`, `useRecentActivity`, `pagePlan` (pin top 3) |
| Look | `broadcast.module.css` (512 lines) | fixed navy theme as `--tv-*` tokens on `.tv`; all sizes in `em` of a font derived from the screen (1080p = 4K layout) |
| Data/rules reused | `waves/activeWaves.ts`, `live/liveRanking.ts` (`rankLive`), `results/officialOrder.ts`, `live/useRankFlip.ts`, `useLiveTrend`, `waves/raceClock.tsx`, `feedStatus.ts`, `ResultsStatusBadge` | all rules live here; TV only presents them |

Already good: no ranking duplicated; resolution independent; stale/ended data flagged; wake lock; pages rotate on their own.

## 3. Gaps against the requirements

1. A viewer must pick a tab; there is no automatic scene rotation across Race / Live / Results.
2. Nothing to show before the race or between waves (only a "NOT RUNNING" status) → the screen can look empty.
3. No *BeforeRace* or *ComingUpNext* scene; *WaveResults* (a finished wave's approved categories) is not shown.
4. Look, layout and animations are hard-wired in one CSS file and in the views.
5. No ticker, no sponsor slots.
6. Scene changes are tab switches, not transitions.
7. Recovery: a failed first load shows an error page; there is no "last good data" fallback.

## 4. Target architecture (inside `share/broadcast/`)

```
share/broadcast/
├─ (existing files stay in place during migration; they become scene internals)
├─ core/
│  ├─ types.ts           BroadcastSnapshot, SceneDefinition, SceneProps, Theme, TransitionSpec, SlotConfig, TickerItem, BroadcastConfig
│  ├─ dataAdapter.ts     buildSnapshot(feed, now): pure → BroadcastSnapshot  (wraps summarizeWaves/rankLive/officialOrder; no rules of its own)
│  ├─ sceneRegistry.ts   ordered list of SceneDefinition; register / replace by id
│  ├─ scheduler.ts       pure: buildPlaylist(snapshot, config) → scene ids; nextScene(); dwell limits
│  ├─ useBroadcastEngine.ts   timers, visibility, transitions, per-scene error skip, last-good-snapshot cache
│  ├─ fallback.ts        guarantees a non-empty playlist
│  └─ config.ts          DEFAULT_BROADCAST_CONFIG (durations, order, enabled scenes, slots, theme id, transition id)
├─ scenes/
│  ├─ BeforeRace/        NEW   race name, date, place, countdown to first start, waves & categories, sponsor
│  ├─ ComingUpNext/      NEW   next wave: start time, countdown, categories, rider counts
│  ├─ LiveStandings/     wraps existing BroadcastLive
│  ├─ WaveResults/       NEW   approved categories of the wave that just finished (existing results rows)
│  ├─ FinalResults/      wraps existing BroadcastResults (PROVISIONAL / OFFICIAL tag kept)
│  └─ RaceOverview/      wraps existing BroadcastRace (schedule)
├─ themes/
│  ├─ types.ts           Theme = { id, className, tokens, Frame?, views? }
│  └─ default/           the CURRENT look, extracted from broadcast.module.css (pixel-identical goal)
├─ animations/
│  ├─ transitions.ts     presets: fade (default), slide, none; reduced-motion aware
│  └─ SceneStage.tsx     two layers: outgoing + incoming; no page reload, no unmount flash
├─ ticker/
│  ├─ Ticker.tsx         CSS marquee, pauses when hidden
│  └─ tickerSources.ts   derived items from the snapshot + static messages from config
├─ advertising/
│  ├─ AdSlot.tsx         renders one slot: rotates image / video / text items; skips a broken asset
│  └─ slots.ts           named positions: header-right, footer-left, side, interlude
└─ __tests__/
```

You asked for `plugins/`; at this size a `plugins/` layer would be over-engineering. `themes/`, `animations/`, `ticker/`, `advertising/` are the replaceable parts, and every one is selected by id in `BroadcastConfig`. A dynamic loader can be added later by filling the same registries.

### 4.1 Data adapter (the only door to race data)

`buildSnapshot()` turns the existing feed outputs into one immutable object:

```ts
interface BroadcastSnapshot {
  race: Partial<SharedRace>;
  phase: "before" | "running" | "between" | "finished";   // derived once, here
  waves: WaveSummary[]; activeWaves: WaveSummary[]; nextWave: WaveSummary | null; lastFinishedWave: WaveSummary | null;
  categories: SharedCategory[]; categoriesByKey: Map<string, SharedCategory>;
  ridersByCat: Map<string, PublicRider[]>;
  approvals: Map<string, CategoryApprovalView>; resultsApproval: ResultsApprovalView | null;
  select: {                      // the ONLY place scenes get an order from
    live(wave): LiveEntry[];     //  = rankLive(...)
    results(categoryKey): PublicRider[];   // = officialOrder.rankRiders(...)
  };
  clockOffsetMs: number; freshness: FeedFreshness; updatedAt: number | null; now: number;
}
```

Scenes never call the feed hook, never import the engine, `calculatePosition` or `boardResults`. The UCI removal labels (80% / LAPPED, laps down) reach TV through these two selectors and the shared label helper, so TV can never disagree with the spectator page.

### 4.2 Scene contract

```ts
interface SceneDefinition {
  id: "beforeRace" | "comingUpNext" | "liveStandings" | "waveResults" | "finalResults" | "raceOverview" | string;
  eligible(s: BroadcastSnapshot, cfg: BroadcastConfig): boolean;   // when this scene may air
  weight?: number;                                                 // share of airtime
  dwell: { minMs: number; maxMs: number };
  Component: React.ComponentType<SceneProps>;                      // { snapshot, active, pageMs, onCycleComplete }
}
```

A scene owns its own paging (reusing `useFitRows`, `usePager`, `pagePlan`) and calls `onCycleComplete()` once every page has been shown; the scheduler enforces min/max dwell. Adding a scene = one new folder + one registry line.

### 4.3 Scheduling and rotation

`buildPlaylist(snapshot, config)` is a pure function, so it is fully unit-testable:

| Phase | Eligible scenes (default order) |
|---|---|
| before | BeforeRace → RaceOverview → ComingUpNext (when a start time is known) |
| running | LiveStandings (one pass per active wave) ↔ ComingUpNext ↔ RaceOverview ↔ WaveResults (just-finished wave) — LiveStandings gets the largest weight |
| between | WaveResults → ComingUpNext → RaceOverview |
| finished | FinalResults (PROVISIONAL / OFFICIAL kept) → RaceOverview |

The playlist is recomputed when the snapshot changes; the current scene keeps airing until it ends or becomes ineligible. `?tab=` stays as back-compat and now means "pin this scene" (operators); with no tab the screen rotates by itself.

### 4.4 Never empty, graceful recovery

- `fallback.ts`: if the playlist would be empty, the engine airs `RaceOverview`; if even that has no data, a branded static card (race name from the last good snapshot, "Waiting for data").
- **Last good snapshot** is kept in memory and in `sessionStorage` (per share token). A failed fetch never blanks the stage: the existing freshness flag ("DATA DELAYED") appears over the cached content.
- **Per-scene error boundary:** a scene that throws is skipped for the rest of the cycle and the next one airs. A watchdog restarts the timer after the tab was hidden.
- No full-page refresh; the feed keeps its current refresh policy (`publicRefresh.ts`).

### 4.5 Themes and layouts

- `Theme = { id, className, tokens, Frame?, views? }`.
- `className` carries the `--tv-*` tokens. The default theme is the **current** look moved out of `broadcast.module.css`.
- `Frame` (optional) is a layout component receiving `{ header, main, ticker, footer, sponsors }` slots, so a designer can move the clock, the ticker or the sponsor areas.
- `views` (optional) lets a theme replace the presentational view of a scene by id, with the same view-model props, while the scene's selection logic stays.
- Sizes stay in `em` of the screen-derived font, so 1080p and 4K remain identical.

### 4.6 Animations and transitions

`SceneStage` crossfades the outgoing and incoming scene (default `fade`, ~600 ms). Presets in `animations/transitions.ts`; selected by id in config. `prefers-reduced-motion` → no movement. The existing rank-flip animation stays inside LiveStandings.

### 4.7 Ticker

`TickerItem { id, text, priority, expiresAt? }`. Derived items (latest wave finished, next start, "Results official") come only from snapshot selectors; static messages come from config. If there is nothing to say, a default brand line shows, so the ticker band is never an empty bar.

### 4.8 Sponsorship slots

> **Superseded (2026-12-01):** advertising is now the shared module `share/advertising/` (TV + mobile spectator):
> placements `TV_HEADER`, `TV_SIDE`, `TV_TICKER`, `TV_FULLSCREEN` (commercial breaks with Commissaire bumpers,
> `share/branding/`), `TV_RESULTS_SPONSOR`. The legacy `BroadcastConfig.slots` below still works and is drawn by the
> shared renderer. See `docs/advertising.md`.

`SlotConfig { id, position, items: [{ kind: "image" | "video" | "text", src, alt?, sponsor?, durationMs }], rotationMs }`. Videos are muted, autoplaying, looping; a failed asset is skipped; no items = the slot collapses (the layout does not leave a hole). Slots are **configuration only**: no admin screen, no remote loading, no server field in this phase. Assets live under `public/` (runtime assets only, as `CLAUDE.md` requires).

## 5. Reuse map

| Existing | Becomes |
|---|---|
| `BroadcastHeader`, `BroadcastFooter`, `chunk`, `paging.ts`, `useBroadcast.ts`, `RaceClock`, `StaleFlag`, `headerStatus` | kept as-is; used by every scene through the default `Frame` |
| `BroadcastLive` / `BroadcastRace` / `BroadcastResults` | wrapped as `LiveStandings` / `RaceOverview` / `FinalResults`; logic unchanged |
| `rankLive`, `useLiveTrend`, `useRankFlip`, `officialOrder`, `activeWaves`, `feedStatus` | untouched; reached through the snapshot |
| `broadcast.module.css` | split: tokens → `themes/default`, layout → `Frame`, scene rules stay with their scene |

## 6. Isolation guarantees (enforced by tests)

- An import-boundary test fails if anything under `broadcast/scenes`, `themes`, `ticker`, `advertising`, `animations` imports `shared/race/engine`, `utils/calculatePosition`, `utils/boardResults`, or anything under `race/[id]/` (judge UI).
- The mobile spectator tree (`SharePage` non-TV branch, `live/LiveTab`, `results/*`) must not change; its existing tests (`spectatorPage`, `publicRace2`, `liveMotion`, `guest-share.spec`) stay green and unmodified.
- Ranking digests (`src/app/test/ranking`) must be identical before and after.

## 7. Phased plan (each phase ends with the full regression gate)

| Phase | Content | Exit criterion |
|---|---|---|
| P0 | Baseline: render snapshots / Playwright screenshots of the existing TV from mocked feeds | recorded, committed |
| P1 | `core/` (adapter, registry, scheduler, engine, fallback) + 3 existing views wrapped as scenes + **BeforeRace and ComingUpNext** + WaveResults | pinned `?tab=` output identical to P0; rotation works; never empty in every phase |
| P2 | `themes/default` extraction, `SceneStage` transitions | default theme pixel-identical to P0 |
| P3 | Ticker and sponsor slots (config-driven, off or default line when unconfigured) | no layout change when unconfigured |
| P4 | Hardening: error boundaries, cache, reduced motion, long soak | 8 h run: no memory growth, no blank frame |

BeforeRace, ComingUpNext and the never-empty guarantee ship in the first release (P1), as requested.

## 8. Test plan (summary)

- **Unit:** `buildSnapshot` phases, `buildPlaylist` per phase, dwell limits, fallback, ticker derivation, slot rotation.
- **Component:** each scene from fixed snapshots (before, running one wave, two waves, between, finished provisional, finished official, stale, empty).
- **Boundary:** the import test above.
- **Playwright (mocked API, like `guest-share.spec`):** full-race timeline compressed with a fake clock; network drop and recovery; reduced motion; 1080p and 4K viewport; no interaction needed for 30 min.
- **Performance:** no per-second page re-render (clock stays its own component), memory over a long run.

## 9. Open questions

1. Where sponsor/ticker config lives for now: code constants (proposed) or a per-race field later (needs server change, not now).
2. Sponsor assets hosting: `public/` (proposed) versus an external URL.
3. WaveResults shows **approved categories only** (consistent with spectators); confirm that unapproved categories stay hidden.
4. Hebrew/RTL on TV: existing `dir="auto"` behaviour kept.
5. Countdown time zone: reuse the race's scheduled-start rule (`guestPolling.scheduledStartMs`, Asia/Jerusalem by default).

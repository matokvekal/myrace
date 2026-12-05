import type { SharedCategory, SharedRace } from "../../../../shared/race/state";
import type { CategoryApprovalView, ResultsApprovalView } from "../../../../shared/race/approval";
import type { FeedFreshness } from "../../feedStatus";
import type { PublicRider } from "../../usePublicRaceFeed";
import { activeWaves, nextWave, type WaveSummary } from "../../waves/activeWaves";
import type { BroadcastPhase, BroadcastSnapshot } from "./types";

export interface SnapshotInput {
  race: Partial<SharedRace>;
  waves: WaveSummary[];
  categories: SharedCategory[];
  ridersByCat: Map<string, PublicRider[]>;
  categoriesByKey: Map<string, SharedCategory>;
  approvals: Map<string, CategoryApprovalView>;
  resultsApproval: ResultsApprovalView | null;
  clockOffsetMs: number;
  freshness: FeedFreshness;
  updatedAt: number | null;
  topN?: number;
}

/** Where the race stands, from the public data only (never inferred from a rider's position or laps). */
export function phaseOf(race: Partial<SharedRace>, waves: WaveSummary[]): BroadcastPhase {
  if (race.status === "finished") return "finished";
  if (activeWaves(waves).length > 0) return "running";
  // A wave that ran (finished, or left running past its LIVE window) means the race has started.
  return waves.some((w) => w.state === "finished" || w.state === "unfinished") ? "between" : "before";
}

/** The wave that finished last, whatever else is going on. */
export function lastFinished(waves: WaveSummary[]): WaveSummary | null {
  const done = waves.filter((w) => w.state === "finished");
  if (done.length === 0) return null;
  return done.reduce((a, b) => ((b.finishedAt ?? 0) >= (a.finishedAt ?? 0) ? b : a));
}

/** One immutable picture of the public feed for the broadcast engine and its scenes. Pure. */
export function buildSnapshot(input: SnapshotInput, now: number): BroadcastSnapshot {
  return {
    race: input.race,
    phase: phaseOf(input.race, input.waves),
    waves: input.waves,
    activeWaves: activeWaves(input.waves),
    nextWave: nextWave(input.waves),
    lastFinishedWave: lastFinished(input.waves),
    categories: input.categories,
    categoriesByKey: input.categoriesByKey,
    ridersByCat: input.ridersByCat,
    approvals: input.approvals,
    resultsApproval: input.resultsApproval,
    clockOffsetMs: input.clockOffsetMs,
    freshness: input.freshness,
    updatedAt: input.updatedAt,
    topN: input.topN,
    now,
  };
}

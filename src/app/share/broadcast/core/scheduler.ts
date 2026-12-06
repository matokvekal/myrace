import type { BroadcastConfig, BroadcastPhase, BroadcastSnapshot, SceneDefinition, SceneId } from "./types";

/**
 * The order scenes air in, per phase. LIVE standings gets the largest share while a wave is on course (it appears
 * between every other scene). A category whose top N is settled leaves LIVE; when none is left to fight for, LIVE gives way
 * to the TOP N results (model/decided.ts). A scene only airs when it is eligible AND not switched off AND has not failed this
 * round; the overview is always eligible, so the playlist is never empty (and a static card is the last resort).
 */
export const PHASE_ORDER: Record<BroadcastPhase, SceneId[]> = {
  before: ["beforeRace", "comingUpNext", "raceOverview"],
  running: ["liveStandings", "comingUpNext", "liveStandings", "topResults", "waveResults", "liveStandings", "raceOverview"],
  between: ["topResults", "waveResults", "comingUpNext", "raceOverview"],
  finished: ["finalResults", "raceOverview"],
};

/** A scene that throws while deciding is simply not eligible. */
function safeEligible(scene: SceneDefinition | undefined, snapshot: BroadcastSnapshot): boolean {
  try {
    return !!scene?.eligible(snapshot);
  } catch {
    return false;
  }
}

/** The playlist for this moment. Pure: same snapshot + config + failures, same list. Never empty. */
export function buildPlaylist(
  snapshot: BroadcastSnapshot,
  config: BroadcastConfig,
  scenes: readonly SceneDefinition[],
  failed: ReadonlySet<SceneId> = new Set(),
): SceneId[] {
  const byId = new Map(scenes.map((s) => [s.id, s]));
  const airs = (id: SceneId) => !config.disabled.includes(id) && !failed.has(id) && safeEligible(byId.get(id), snapshot);
  const list = PHASE_ORDER[snapshot.phase].filter(airs);
  if (list.length > 0) return list;
  // Everything eligible failed or is switched off: the overview if it can still air, else the static card.
  if (!failed.has("raceOverview") && byId.has("raceOverview")) return ["raceOverview"];
  return ["fallback"];
}

/** How long a scene airs (never below one second). */
export const dwellFor = (id: SceneId, config: BroadcastConfig): number => Math.max(1_000, config.dwellMs[id] ?? 10_000);

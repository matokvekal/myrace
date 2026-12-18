/**
 * Race story for Modern TV — pure, presentation only. Derived from the already-ranked LIVE entries; it never changes an
 * order. Final lap comes from the official bell/flag rule (shared/race/finishPhases), the same the judges' screen and the
 * server use. "Battle" states are a simple reading of small time gaps between riders on the same lap.
 */
import { groupPhase, NO_GROUP_PHASE, riderPhase, type PhaseRider } from "../../../../shared/race/finishPhases";
import { effectiveTotalLaps, groupKey } from "../../../../shared/race/engine";
import type { SharedCategory, SharedRider } from "../../../../shared/race/state";
import { classifyMotion } from "../../live/rankMotion";
import type { LiveEntry } from "../../live/liveRanking";
import { categoryKey, isOutRider } from "../../waves/activeWaves";
import type { PublicRider } from "../../usePublicRaceFeed";

// ---------------------------------------------------------------- laps

const phaseRider = (r: PublicRider, c: SharedCategory): PhaseRider => ({
  laps: effectiveTotalLaps(c, r as SharedRider),
  crossings: (r.lapsDetails ?? [])
    .slice(0, r.lapsCounter || 0)
    .map((l) => Date.parse(String(l.endTime)))
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => a - b),
  finished: r.raceStatus === "finished",
  out: isOutRider(r) || !!r.removedRule,
});

/** Riders whose NEXT crossing is their finish (they are on their final lap). */
export function finalLapRiders(categories: SharedCategory[], ridersByCat: Map<string, PublicRider[]>, leaderFinishAll: boolean): Set<string> {
  const groups = new Map<string, { uuid: string; p: PhaseRider }[]>();
  for (const c of categories) {
    const list = groups.get(groupKey(c)) ?? [];
    for (const r of ridersByCat.get(categoryKey(c.name, c.subCategory)) ?? []) if (r.uuid) list.push({ uuid: r.uuid, p: phaseRider(r, c) });
    groups.set(groupKey(c), list);
  }
  const final = new Set<string>();
  for (const list of groups.values()) {
    const phase = leaderFinishAll ? groupPhase(list.map((x) => x.p)) : NO_GROUP_PHASE;
    for (const { uuid, p } of list) {
      if (p.out || p.finished || p.laps <= 0 || p.crossings.length === 0) continue;
      if (riderPhase(p, phase).icon === "flag") final.add(uuid);
    }
  }
  return final;
}

export interface LapContext {
  state: "racing" | "final" | "finished";
  current: number;
  total: number;
  label: string;
}

/** "Lap 3 / 6", "Final lap" or "Finish" — from the leader of the category; null when the distance is unknown. */
export function lapContext(category: Pick<SharedCategory, "laps">, ranking: LiveEntry[], finalRiders: Set<string>): LapContext | null {
  const leader = ranking[0];
  const total = category.laps || leader?.totalLaps || 0;
  if (!total) return null;
  if (!leader || leader.position == null) return { state: "racing", current: 1, total, label: `Lap 1 / ${total}` };
  if (leader.finished) return { state: "finished", current: total, total, label: "Leader finished" };
  const current = Math.min(total, leader.laps + 1);
  if (current === total || finalRiders.has(leader.uuid)) return { state: "final", current, total, label: `Final lap ${current} / ${total}` };
  return { state: "racing", current, total, label: `Lap ${current} / ${total}` };
}

// ---------------------------------------------------------------- position changes

export type Badge = "NEW LEADER" | "PODIUM CHANGE" | "FINAL LAP";

export interface Mark {
  /** Places gained (positive) or lost (negative); 0 when only a badge applies. */
  delta: number;
  badge: Badge | null;
  /** Lead, podium and final-lap changes get the stronger treatment. */
  important: boolean;
  /** Order of the reveal in the dynamic mode: lower places first, the leader last. */
  order: number;
  /** Was not in the previous list of this category. */
  entered: boolean;
}

/** What changed between two rankings of ONE category (shown riders = first `shown`). Empty = nothing to present. */
export function rankChanges(prev: LiveEntry[], next: LiveEntry[], shown: number, prevFinal: Set<string>, nextFinal: Set<string>): Map<string, Mark> {
  const marks = new Map<string, Mark>();
  if (!prev.length) return marks;
  const motions = classifyMotion(prev, next);
  const before = new Map(prev.map((e) => [e.uuid, e.position]));
  const leaderChanged = !!prev[0]?.position && !!next[0]?.position && prev[0].uuid !== next[0].uuid;
  next.slice(0, shown).forEach((e) => {
    if (e.position == null) return;
    const was = before.get(e.uuid);
    const motion = motions.get(e.uuid);
    const delta = motion && motion.kind !== "out" ? motion.delta : 0;
    let badge: Badge | null = null;
    if (leaderChanged && e.position === 1) badge = "NEW LEADER";
    else if (e.position <= 3 && was != null && was > 3) badge = "PODIUM CHANGE";
    else if (e.position <= 3 && delta !== 0) badge = "PODIUM CHANGE";
    else if (nextFinal.has(e.uuid) && !prevFinal.has(e.uuid)) badge = "FINAL LAP";
    if (!delta && !badge) return;
    marks.set(e.uuid, { delta, badge, important: badge !== null, order: 0, entered: was == null });
  });
  const places = new Map(next.map((e) => [e.uuid, e.position ?? 0]));
  [...marks.keys()].sort((a, b) => places.get(b)! - places.get(a)!).forEach((uuid, i) => (marks.get(uuid)!.order = i));
  return marks;
}

// ---------------------------------------------------------------- battles

export const BATTLE_MS = 5_000;
export const CLOSING_BY_MS = 3_000;
export const CLOSING_WITHIN_MS = 15_000;

export interface Battle {
  kind: "first" | "podium" | "closing";
  label: string;
  uuids: [string, string];
  ms: number;
}

/** Time between neighbours on the same lap, still racing. Key = "ahead>behind". */
export function neighbourGaps(ranking: LiveEntry[], limit = 6): Map<string, number> {
  const gaps = new Map<string, number>();
  for (let i = 1; i < Math.min(ranking.length, limit + 1); i++) {
    const a = ranking[i - 1];
    const b = ranking[i];
    if (a.position == null || b.position == null || a.finished || b.finished) continue;
    if (a.laps !== b.laps || a.elapsedMs == null || b.elapsedMs == null) continue;
    const ms = b.elapsedMs - a.elapsedMs;
    if (ms >= 0) gaps.set(`${a.uuid}>${b.uuid}`, ms);
  }
  return gaps;
}

/** At most one battle per category: for the lead, then for the podium, then a gap that is closing. */
export function findBattle(ranking: LiveEntry[], previousGaps: Map<string, number> = new Map()): Battle | null {
  const gaps = neighbourGaps(ranking);
  const pair = (i: number) => (ranking[i] && ranking[i + 1] ? ([ranking[i].uuid, ranking[i + 1].uuid] as [string, string]) : null);
  const at = (i: number) => {
    const p = pair(i);
    const ms = p ? gaps.get(`${p[0]}>${p[1]}`) : undefined;
    return p && ms != null ? { uuids: p, ms } : null;
  };
  const first = at(0);
  if (first && first.ms <= BATTLE_MS) return { kind: "first", label: "Battle for 1st", ...first };
  const podium = at(2);
  if (podium && podium.ms <= BATTLE_MS) return { kind: "podium", label: "Battle for podium", ...podium };
  for (let i = 0; i < 5; i++) {
    const g = at(i);
    if (!g || g.ms > CLOSING_WITHIN_MS) continue;
    const was = previousGaps.get(`${g.uuids[0]}>${g.uuids[1]}`);
    if (was != null && was - g.ms >= CLOSING_BY_MS) return { kind: "closing", label: `Closing on ${i + 1}${["st", "nd", "rd"][i] ?? "th"}`, ...g };
  }
  return null;
}

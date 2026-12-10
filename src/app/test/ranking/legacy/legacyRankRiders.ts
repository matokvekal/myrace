/**
 * FROZEN REFERENCE — DO NOT EDIT, DO NOT IMPORT FROM APP CODE.
 * Copy of rankRiders() from src/shared/race/engine.ts at commit 35d5c36 (1.2.1-rc.8), with its three
 * tiny helpers (OUT, isIgnored, categoryKey/categoryOfRider) inlined so it cannot drift if the
 * originals change. Same behaviour, same mutation of state.riders[*].position_*.
 */
import type { RaceState, RiderUuid, SharedCategory, SharedRider } from "../../../../shared/race/state";

const OUT = new Set(["DNF", "DSQ", "DNS"]);
const isIgnored = (c: SharedCategory | undefined | null): boolean => !!c?.ignored;
const categoryKey = (name: string, sub: string | null | undefined) => `${name}::${sub ?? ""}`;
const categoryOfRider = (state: RaceState, r: Pick<SharedRider, "category" | "subCategory">): SharedCategory | undefined =>
  Object.values(state.categories).find((c) => categoryKey(c.name, c.subCategory) === categoryKey(r.category, r.subCategory));


/** Positions for the whole race (calculatePositions). Returns riders whose positions changed. */
export function legacyRankRiders(state: RaceState): RiderUuid[] {
  const timeMs = (t: string | null) => (t ? Date.parse(t) || 0 : 0);
  const byPlace = (a: SharedRider, b: SharedRider) => {
    if (b.lapsCounter !== a.lapsCounter) return b.lapsCounter - a.lapsCounter;
    const at = timeMs(a.timeArrive);
    const bt = timeMs(b.timeArrive);
    if (!at || !bt) return (at ? 0 : 1) - (bt ? 0 : 1);
    return at - bt;
  };
  // Riders of an ignored wave keep their data but take no position.
  const active = Object.values(state.riders).filter((r) => !OUT.has(r.status) && !isIgnored(categoryOfRider(state, r)));
  const pos = new Map<RiderUuid, [number, number]>();
  const groups = new Map<string, SharedRider[]>();
  for (const r of active) {
    const k = categoryKey(r.category, r.subCategory);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  for (const g of groups.values()) g.sort(byPlace).forEach((r, i) => pos.set(r.uuid, [i + 1, 0]));
  [...active].sort(byPlace).forEach((r, i) => pos.get(r.uuid)![1] = i + 1);
  const changed: RiderUuid[] = [];
  for (const r of Object.values(state.riders)) {
    const [pc, pr] = pos.get(r.uuid) ?? [0, 0];
    if (r.position_category !== pc || r.position_race !== pr) {
      r.position_category = pc;
      r.position_race = pr;
      changed.push(r.uuid);
    }
  }
  return changed;
}

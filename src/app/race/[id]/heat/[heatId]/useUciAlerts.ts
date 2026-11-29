import { useMemo } from "react";
import type { CategoryProps, RiderProps } from "@/types/types";
import { useTick } from "@/utils/liveTicker";
import { riderInCategory } from "../../schedule/Schedule";
import { detectUciAlerts, type DetectRider, type UciAlert } from "../../../../../shared/race/classification/detection";

/** Re-check the clock-based part (a rider overdue for the lap being ridden) this often. */
export const UCI_ALERT_TICK_MS = 5_000;

const NONE: ReadonlyMap<number, UciAlert> = new Map();

const toDetect = (r: RiderProps): DetectRider => ({
  key: r.id,
  lapsCounter: r.lapsCounter ?? 0,
  lapsDetails: r.lapsDetails ?? [],
  status: r.status,
  raceStatus: r.raceStatus,
  removedRule: r.removedRule ?? null,
});

/**
 * UCI 80% / LAPPED alerts of the categories on this Live screen, keyed by rider id. Derived on every
 * render from the recorded crossings and a shared 5 s clock (the Live page itself does not re-render
 * every second): nothing is stored, nothing is removed, undo and reload just recompute. Categories
 * with both rules off cost nothing: no clock, no work, the same empty map every time.
 *
 * `riders` must hold EVERY started rider of the categories (finished ones too): the leader's
 * crossings are the reference.
 */
export function useUciAlerts(categories: readonly CategoryProps[], riders: readonly RiderProps[]): ReadonlyMap<number, UciAlert> {
  const withRules = useMemo(() => categories.filter((c) => (c.rule80 || c.ruleLapped) && c.status !== "upcoming"), [categories]);
  const active = withRules.length > 0;
  const now = useTick(UCI_ALERT_TICK_MS, active);
  return useMemo(() => {
    if (!active) return NONE;
    const out = new Map<number, UciAlert>();
    for (const c of withRules) {
      const inCategory = riders.filter((r) => riderInCategory(r, c)).map(toDetect);
      const found = detectUciAlerts({ laps: c.laps, rule80: !!c.rule80, ruleLapped: !!c.ruleLapped }, inCategory, now);
      for (const [id, alert] of found) out.set(id as number, alert);
    }
    return out;
  }, [active, withRules, riders, now]);
}

import { useEffect, useMemo, useRef, useState } from "react";
import type { CategoryProps, RiderProps } from "@/types/types";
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

function sameAlerts(a: ReadonlyMap<number, UciAlert>, b: ReadonlyMap<number, UciAlert>): boolean {
  if (a.size !== b.size) return false;
  for (const [id, alert] of a) {
    const other = b.get(id);
    if (!other || other.rule !== alert.rule || other.pct80 !== alert.pct80 || other.lapped !== alert.lapped) return false;
  }
  return true;
}

/**
 * UCI 80% / LAPPED alerts of the categories on this Live screen, keyed by rider id. Derived from the recorded
 * crossings and the clock: nothing is stored, nothing is removed, undo and reload just recompute.
 *
 * The Live page must NOT re-render on a clock (CLAUDE.md, Live renders): a timer re-checks every 5 s but asks
 * the page to render ONLY when the set of alerts actually changed, and an unchanged result keeps the very same
 * Map. Categories with both rules off cost nothing: no timer, no work, the same empty Map every time.
 *
 * `riders` must hold EVERY started rider of the categories (finished ones too): the leader's crossings are the
 * reference. `leaderFinishAll` is the race setting (undefined = on), as for the bell and flag.
 */
export function useUciAlerts(
  categories: readonly CategoryProps[],
  riders: readonly RiderProps[],
  leaderFinishAll?: boolean,
): ReadonlyMap<number, UciAlert> {
  const withRules = useMemo(() => categories.filter((c) => (c.rule80 || c.ruleLapped) && c.status !== "upcoming"), [categories]);
  const active = withRules.length > 0;
  const [bump, setBump] = useState(0);
  const last = useRef<ReadonlyMap<number, UciAlert>>(NONE);

  const compute = useRef<(now: number) => ReadonlyMap<number, UciAlert>>(() => NONE);
  compute.current = (now) => {
    if (!active) return NONE;
    const out = new Map<number, UciAlert>();
    for (const c of withRules) {
      const inCategory = riders.filter((r) => riderInCategory(r, c)).map(toDetect);
      const found = detectUciAlerts({ laps: c.laps, rule80: !!c.rule80, ruleLapped: !!c.ruleLapped, leaderFinishAll }, inCategory, now);
      for (const [id, alert] of found) out.set(id as number, alert);
    }
    return out;
  };

  const alerts = useMemo(() => {
    const next = compute.current(Date.now());
    const out = sameAlerts(last.current, next) ? last.current : next;
    last.current = out;
    return out;
    // `bump` is the timer asking for a fresh look.
  }, [active, withRules, riders, leaderFinishAll, bump]);

  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => {
      if (!sameAlerts(last.current, compute.current(Date.now()))) setBump((b) => b + 1);
    }, UCI_ALERT_TICK_MS);
    return () => clearInterval(t);
  }, [active]);

  return alerts;
}

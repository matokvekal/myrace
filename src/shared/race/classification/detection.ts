/**
 * UCI 80% / LAPPED rules: DETECTION of riders the commissaire should look at. Pure; derived from
 * recorded crossings and the clock only, never stored, so an Undo, a reload or another device gives
 * the same answer. It NEVER removes anybody: it only raises an alert, the commissaire decides.
 *
 * Interpretation (decisions D1 to D6, UCI MTB Regulations 4.2.063 / 4.2.064):
 *  - "The leader" of a category is the first rider of THAT category to complete each lap.
 *  - 80% rule (D1, D2): a rider is flagged when, at their lap crossing, they are at least 80% of the
 *    leader's FIRST-lap time behind the leader's crossing of the same lap. Before they cross, the
 *    same test runs against the clock (the leader crossed the lap they are still riding, and that was
 *    already 80% of the first lap ago). The rule does not apply to a rider on their final lap (D4):
 *    when their next crossing finishes them (bell / flag phase, shared with the Live screen).
 *  - Lapped rule (D5): the leader's crossing of lap j+1 comes before the rider's crossing of lap j.
 *    Using crossings only, a difference of ONE lap counter proves nothing, so the test is "the leader
 *    has completed at least two laps more than the rider" at that moment (the rider is certainly
 *    more than a lap behind). It is a candidate to confirm, never a decision.
 *  - Both are tested only for riders still racing, never for DNF/DSQ/DNS or an already removed rider.
 *  - Crossings are compared as absolute times, and the first-lap time is the leader's own lap (its start to its
 *    first crossing). A category whose riders start at different moments is judged on that same basis.
 */
// eslint-disable-next-line no-restricted-imports -- sibling module inside src/shared/race, not app/server code
import { groupPhase, NO_GROUP_PHASE, riderPhase, type PhaseRider } from "../finishPhases";
import type { RemovalRule } from "./types";

export interface DetectRider {
  key: string | number;
  lapsCounter: number;
  /** Recorded laps, in order; only `startTime`/`endTime` are read. */
  lapsDetails: ReadonlyArray<{ startTime: Date | string | number | null; endTime: Date | string | number | null }>;
  status: string;
  raceStatus: string;
  removedRule?: RemovalRule | null;
}

export interface DetectCategory {
  /** Category laps (the rider's own target); 0/null = unknown. */
  laps: number | null | undefined;
  rule80: boolean;
  ruleLapped: boolean;
  /** race.leaderFinishAll (undefined = on). Off = no group bell / finish phase, exactly as on the card. */
  leaderFinishAll?: boolean;
}

export interface UciAlert {
  /** Which rule the rider triggered; "lapped" wins when both apply. */
  rule: RemovalRule;
  pct80: boolean;
  lapped: boolean;
}

/** The 80% threshold: 80% of the leader's first lap. */
export const PCT80_FACTOR = 0.8;

const OUT = new Set(["DNF", "DSQ", "DNS"]);
const ms = (v: Date | string | number | null | undefined): number => (v == null ? NaN : v instanceof Date ? v.getTime() : typeof v === "number" ? v : Date.parse(v));

/** Counted crossings (ms), in lap order, of one rider. */
function crossingsOf(r: DetectRider): number[] {
  const out: number[] = [];
  for (const l of r.lapsDetails.slice(0, Math.max(0, r.lapsCounter))) {
    const t = ms(l?.endTime);
    if (Number.isFinite(t)) out.push(t);
  }
  return out.sort((a, b) => a - b);
}

/**
 * The alerts of ONE category at time `now` (ms). Returns only riders with an alert; a category with both
 * rules off (or fewer than two riders) returns an empty map without any work.
 */
export function detectUciAlerts(cat: DetectCategory, riders: readonly DetectRider[], now: number): Map<string | number, UciAlert> {
  const alerts = new Map<string | number, UciAlert>();
  if (!cat.rule80 && !cat.ruleLapped) return alerts;

  const racing = riders.filter((r) => !OUT.has(r.status) && !r.removedRule);
  const crossings = new Map<string | number, number[]>(racing.map((r) => [r.key, crossingsOf(r)]));

  // The leader's crossing of each lap: the first rider of the category to complete it.
  const leaderAt: number[] = [];
  const maxLaps = Math.max(0, ...[...crossings.values()].map((c) => c.length));
  for (let lap = 1; lap <= maxLaps; lap++) {
    let first = Infinity;
    for (const c of crossings.values()) if (c.length >= lap && c[lap - 1] < first) first = c[lap - 1];
    leaderAt[lap] = first;
  }
  if (!Number.isFinite(leaderAt[1])) return alerts; // nobody completed a lap yet: nothing to compare with

  // The leader's first-lap TIME: the first rider across the line, from that rider's own start.
  let firstLapMs = NaN;
  for (const r of racing) {
    const c = crossings.get(r.key)!;
    if (c.length >= 1 && c[0] === leaderAt[1]) {
      const start = ms(r.lapsDetails[0]?.startTime);
      if (Number.isFinite(start)) firstLapMs = c[0] - start;
      break;
    }
  }
  const threshold = Number.isFinite(firstLapMs) && firstLapMs > 0 ? PCT80_FACTOR * firstLapMs : NaN;

  // Final-lap exception and group phases come from the same machine as the bell / flag on the card.
  const laps = cat.laps && cat.laps > 0 ? cat.laps : 0;
  const phaseRiders: PhaseRider[] = riders.map((r) => ({ laps, crossings: crossingsOf(r), finished: r.raceStatus === "finished", out: OUT.has(r.status) || !!r.removedRule }));
  const group = cat.leaderFinishAll === false ? NO_GROUP_PHASE : groupPhase(phaseRiders);

  for (const [i, r] of riders.entries()) {
    if (OUT.has(r.status) || r.removedRule || r.raceStatus !== "running") continue;
    const mine = crossings.get(r.key)!;
    const k = mine.length;

    // 80%: late at the last crossing, or already overdue for the lap being ridden.
    let pct80 = false;
    if (cat.rule80 && Number.isFinite(threshold)) {
      const exempt = riderPhase(phaseRiders[i], group).nextCrossingFinishes; // on the final lap (or the group is finishing)
      if (!exempt) {
        const lateAtCrossing = k >= 1 && Number.isFinite(leaderAt[k]) && mine[k - 1] - leaderAt[k] >= threshold;
        const overdue = Number.isFinite(leaderAt[k + 1]) && now - leaderAt[k + 1] >= threshold;
        pct80 = lateAtCrossing || overdue;
      }
    }

    // LAPPED: the leader got round once more than the rider could have, at the rider's last crossing
    // (leader's lap k+1 before the rider's lap k) or while the rider is still on the lap (leader's lap k+2 done).
    let lapped = false;
    if (cat.ruleLapped) {
      const atCrossing = k >= 1 && Number.isFinite(leaderAt[k + 1]) && leaderAt[k + 1] < mine[k - 1];
      const pending = Number.isFinite(leaderAt[k + 2]);
      lapped = atCrossing || pending;
    }

    if (pct80 || lapped) alerts.set(r.key, { rule: lapped ? "lapped" : "pct80", pct80, lapped });
  }
  return alerts;
}

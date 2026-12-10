/** The one label for a removed rider, used by the app, the spectator pages and the TV. */
import type { RemovalRule } from "./types";

export const REMOVAL_RULE_LABEL: Readonly<Record<RemovalRule, string>> = { pct80: "80%", lapped: "LAPPED" };

/** Laps the rider is down on the category's distance (never negative). */
export const lapsDown = (categoryLaps: number | null | undefined, lapsCompleted: number): number =>
  categoryLaps && categoryLaps > 0 ? Math.max(0, categoryLaps - Math.max(0, lapsCompleted)) : 0;

/** "-1 LAP" / "-2 LAPS", or "" when there is nothing down or the distance is unknown. */
export const lapsDownText = (down: number): string => (down > 0 ? `-${down} ${down === 1 ? "LAP" : "LAPS"}` : "");

/** "80% / -2 LAPS", "LAPPED / -1 LAP" or just "80%"; null when the rider is not removed. */
export function removalLabel(
  r: { removedRule?: RemovalRule | null; lapsCounter?: number | null },
  categoryLaps: number | null | undefined,
): string | null {
  if (!r.removedRule) return null;
  const down = lapsDownText(lapsDown(categoryLaps, r.lapsCounter ?? 0));
  return down ? `${REMOVAL_RULE_LABEL[r.removedRule]} / ${down}` : REMOVAL_RULE_LABEL[r.removedRule];
}

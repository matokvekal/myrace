/**
 * Whether Race TV may offer an OVERALL classification (both layouts). Cross-country formats (XC, XCO, XCC…) are decided
 * per category — separate starts and lap counts — so a board across categories would mislead. Presentation only: the
 * ranking itself is unchanged.
 *
 * The race has no XC field: the free-text Type decides when it names a format, otherwise the discipline. MTB (also the
 * default when none is set) counts as cross-country; Gravel has an overall.
 */
import type { SharedRace } from "../../../../shared/race/state";

const CROSS_COUNTRY = /\bXC[OCETR]?\b|cross[\s-]?country|short[\s-]track/i;
const HAS_OVERALL = /\b(XCM|XCP|marathon|road|gravel|criterium|time[\s-]trial)\b/i;

export function hasOverallClassification(race: Partial<Pick<SharedRace, "type" | "raceType">>): boolean {
  const type = race.type ?? "";
  if (CROSS_COUNTRY.test(type)) return false;
  return HAS_OVERALL.test(type) || race.raceType === "Gravel";
}

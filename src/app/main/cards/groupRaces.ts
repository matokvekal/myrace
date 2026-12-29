import { parseRaceDate } from "@/utils/raceDashboard";
import type { CatalogMode, CatalogSort } from "@/stores/catalogViewStore";
import { artKind } from "./RaceArt";
import type { Race } from "./RaceDayCard";

export type RaceGroup = { key: string; title: string; races: Race[] };

const byDate = (sort: CatalogSort) => (a: Race, b: Race) => {
  const d = (parseRaceDate(a.date) || 0) - (parseRaceDate(b.date) || 0) || a.id - b.id;
  return sort === "newest" ? -d : d;
};

export const sortRaces = (races: Race[], sort: CatalogSort) => [...races].sort(byDate(sort));

/** Groups in the order of their first race, so the chosen sort orders groups and the races inside them alike. */
export function groupRaces(races: Race[], mode: Exclude<CatalogMode, "all">, sort: CatalogSort, locale: string, noDate: string): RaceGroup[] {
  const groups = new Map<string, RaceGroup>();
  for (const race of sortRaces(races, sort)) {
    const time = parseRaceDate(race.date);
    const d = time ? new Date(time) : null;
    let key: string;
    let title: string;
    if (mode === "discipline") key = title = artKind(race);
    else if (mode === "name") {
      title = race.name.trim();
      key = title.toLocaleLowerCase();
    } else if (!d) {
      key = "none";
      title = noDate;
    } else if (mode === "year") key = title = String(d.getFullYear());
    else {
      key = `${d.getFullYear()}-${d.getMonth()}`;
      title = d.toLocaleDateString(locale, { month: "long", year: "numeric" });
    }
    const group = groups.get(key);
    if (group) group.races.push(race);
    else groups.set(key, { key, title, races: [race] });
  }
  return [...groups.values()];
}

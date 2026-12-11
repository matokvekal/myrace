/**
 * The figures of the final race report (TASK-028 phase 3), counted from the race data as it is:
 * no stored statistics. Ignored categories are left out, as on the rider list. The entries, the
 * summary and the screen are added once their storage is approved.
 */
import type { CategoryProps, RiderProps } from "@/types/types";
import { buildSchedule, DEFAULT_WAVE_GAP_MINUTES } from "../schedule/Schedule";
import { startRows, type StartRow } from "../raceMode/organizerReport";
import { categoryLabel } from "@/utils/startListDoc";

export interface Counts { registered: number; starters: number; finishers: number; dns: number; dnf: number; dsq: number }
export interface GroupCounts extends Counts { wave: number; category: string }

export interface RaceFigures {
  total: Counts;
  waves: (Counts & { wave: number })[];
  categories: GroupCounts[];
  starts: StartRow[];
}

const empty = (): Counts => ({ registered: 0, starters: 0, finishers: 0, dns: 0, dnf: 0, dsq: 0 });

function count(into: Counts, rider: RiderProps): void {
  into.registered += 1;
  const status = String(rider.status);
  if (status === "DNS") {
    into.dns += 1;
    return;
  }
  // Started: on course or done, or carrying a GO time.
  if (String(rider.raceStatus ?? "upcoming") === "upcoming" && !rider.timeStartRace) return;
  into.starters += 1;
  if (status === "DNF") into.dnf += 1;
  else if (status === "DSQ") into.dsq += 1;
  else if (status === "finished" || String(rider.raceStatus) === "finished") into.finishers += 1;
}

export function raceFigures(categories: CategoryProps[], riders: RiderProps[]): RaceFigures {
  const schedule = buildSchedule(categories.filter((c) => !c.ignored), DEFAULT_WAVE_GAP_MINUTES);
  const total = empty();
  const waves: RaceFigures["waves"] = [];
  const groups: GroupCounts[] = [];
  [...schedule.entries()].sort(([a], [b]) => a - b).forEach(([wave, starts]) => {
    const waveCounts = { wave, ...empty() };
    starts.forEach((cats) => cats.forEach((c) => {
      const group: GroupCounts = { wave, category: categoryLabel(c.name, c.subCategory), ...empty() };
      for (const r of riders) {
        if (r.category !== c.name || (r.subCategory ?? null) !== (c.subCategory ?? null)) continue;
        count(group, r);
        count(waveCounts, r);
        count(total, r);
      }
      groups.push(group);
    }));
    waves.push(waveCounts);
  });
  return { total, waves, categories: groups, starts: startRows(schedule, riders) };
}

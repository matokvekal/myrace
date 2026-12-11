/**
 * The final race report (TASK-028 phase 3): figures counted from the race data as it is (no stored
 * statistics; ignored categories left out, as on the rider list), and the document that is shared.
 */
import type { CategoryProps, RiderProps } from "@/types/types";
import { buildSchedule, DEFAULT_WAVE_GAP_MINUTES } from "../schedule/Schedule";
import { clockOf, startRows, type StartRow } from "../raceMode/organizerReport";
import { categoryLabel } from "@/utils/startListDoc";
import type { DocSection, TableDoc } from "@/utils/shareTable";
import type { ReportEntry, ReportFinal } from "@/services/live/liveClient";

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

export function finalReportDoc(
  race: { name: string; location?: string | null; date?: string | null },
  figures: RaceFigures,
  /** Only the entries chosen for the report. */
  entries: ReportEntry[],
  final: ReportFinal,
  t: (key: string, fallback: string) => string,
): TableDoc {
  const title = `${race.name} · ${t("raceReport.title", "Race report")}`;
  const counts = [
    t("raceReport.registered", "Registered"), t("raceReport.starters", "Starters"), t("raceReport.finishers", "Finishers"), "DNS", "DNF", "DSQ",
  ];
  const values = (c: Counts) => [c.registered, c.starters, c.finishers, c.dns, c.dnf, c.dsq];
  const wave = t("riderList.wave", "Wave");
  const category = t("riderList.category", "Category");
  const text = (heading: string, body: string): DocSection[] => (body.trim() ? [{ title: heading, columns: [heading], rows: [[body.trim()]] }] : []);

  return {
    fileName: title,
    title,
    sections: [
      {
        columns: [t("raceReport.race", "Race"), t("raceReport.location", "Location"), t("raceReport.date", "Date")],
        rows: [[race.name, race.location ?? "", race.date ?? ""]],
      },
      { title: t("raceReport.participation", "Participation"), columns: counts, rows: [values(figures.total)] },
      { title: t("raceReport.byWave", "By wave"), columns: [wave, ...counts], rows: figures.waves.map((w) => [w.wave, ...values(w)]) },
      { title: t("raceReport.byCategory", "By category"), columns: [category, wave, ...counts], rows: figures.categories.map((c) => [c.category, c.wave, ...values(c)]) },
      {
        title: t("organizer.starts", "Start times"),
        columns: [wave, category, t("organizer.scheduled", "Scheduled"), t("organizer.actual", "Actual")],
        rows: figures.starts.map((x) => [x.wave, x.category, x.scheduled, x.actual]),
      },
      ...text(t("raceReport.comments", "General comments and observations"), final.comments),
      ...(entries.length
        ? [{
            title: t("raceReport.officials", "Officials' reports"),
            columns: [t("organizer.time", "Time"), t("organizer.by", "By"), t("raceReport.rider", "Rider"), t("raceReport.place", "Location"), t("raceReport.observation", "Observation")],
            rows: entries.map((e) => [clockOf(e.recordedAt), e.authorName, e.rider, e.location, e.body]),
          }]
        : []),
      ...text(t("raceReport.summary", "Final summary"), final.summary),
    ],
  };
}

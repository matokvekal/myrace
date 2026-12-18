/**
 * The final race report (TASK-028 phase 3): figures counted from the race data as it is (no stored
 * statistics; ignored categories left out, as on the rider list), and the document that is shared.
 */
import type { CategoryProps, RiderProps } from "@/types/types";
import { buildSchedule, DEFAULT_WAVE_GAP_MINUTES } from "../schedule/Schedule";
import { clockOf, countRider, durationText, emptyCounts, waveSummaries, type Counts, type WaveSummary } from "../raceMode/organizerReport";
import { categoryLabel } from "@/utils/startListDoc";
import type { DocSection, TableDoc } from "@/utils/shareTable";
import type { ReportEntry, ReportFinal } from "@/services/live/liveClient";

export type { Counts };
export interface GroupCounts extends Counts { wave: number; category: string }

export interface RaceFigures {
  total: Counts;
  /** One per wave, in start order: times, duration and participation. */
  waves: WaveSummary[];
  categories: GroupCounts[];
}

export function raceFigures(categories: CategoryProps[], riders: RiderProps[]): RaceFigures {
  const schedule = buildSchedule(categories.filter((c) => !c.ignored), DEFAULT_WAVE_GAP_MINUTES);
  const total = emptyCounts();
  const groups: GroupCounts[] = [];
  [...schedule.entries()].sort(([a], [b]) => a - b).forEach(([wave, starts]) => {
    starts.forEach((cats) => cats.forEach((c) => {
      const group: GroupCounts = { wave, category: categoryLabel(c.name, c.subCategory), ...emptyCounts() };
      for (const r of riders) {
        if (r.category !== c.name || (r.subCategory ?? null) !== (c.subCategory ?? null)) continue;
        countRider(group, r);
        countRider(total, r);
      }
      groups.push(group);
    }));
  });
  return { total, waves: waveSummaries(schedule, riders), categories: groups };
}

/** The summary table: one row per wave, then the race totals. */
function summarySection({ waves, total }: RaceFigures, t: (key: string, fallback: string) => string): DocSection {
  const onCourse = (c: Counts) => c.starters - c.finishers - c.dnf - c.dsq;
  const notStarted = (c: Counts) => c.registered - c.starters - c.dns;
  // Other statuses only while something is in them.
  const extras = [
    ...(onCourse(total) > 0 ? [{ label: t("raceReport.onCourse", "On course"), of: onCourse }] : []),
    ...(notStarted(total) > 0 ? [{ label: t("raceReport.notStarted", "Not started"), of: notStarted }] : []),
  ];
  const values = (c: Counts) => [c.registered, c.starters, c.finishers, c.dns, c.dnf, c.dsq, ...extras.map((x) => x.of(c))];
  const starts = waves.map((w) => w.startMs).filter((v): v is number => v != null);
  const firstStart = starts.length ? Math.min(...starts) : null;
  // The race has ended only when every wave has.
  const lastFinish = waves.length && waves.every((w) => w.finishMs != null) ? Math.max(...waves.map((w) => w.finishMs!)) : null;
  const first = (list: string[]) => list.filter(Boolean).sort()[0] ?? "";
  return {
    title: t("raceReport.byWave", "By wave"),
    columns: [
      t("riderList.wave", "Wave"), t("organizer.scheduled", "Scheduled"), t("organizer.actual", "Actual"), t("organizer.finish", "Finish"), t("organizer.duration", "Duration"),
      t("raceReport.registered", "Registered"), t("raceReport.starters", "Starters"), t("raceReport.finishers", "Finishers"), "DNS", "DNF", "DSQ",
      ...extras.map((x) => x.label),
    ],
    rows: [
      ...waves.map((w) => [w.wave, w.scheduled, w.actual, w.finish, w.duration, ...values(w)]),
      [
        t("raceReport.total", "Total"), first(waves.map((w) => w.scheduled)), first(waves.map((w) => w.actual)),
        lastFinish != null ? clockOf(lastFinish) : "", lastFinish != null && firstStart != null ? durationText(lastFinish - firstStart) : "",
        ...values(total),
      ],
    ],
  };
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
      summarySection(figures, t),
      { title: t("raceReport.byCategory", "By category"), columns: [category, wave, ...counts], rows: figures.categories.map((c) => [c.category, c.wave, ...values(c)]) },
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

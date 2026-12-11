/**
 * The organizer's report: start times, riders who did not start, and the start-list changes.
 * DNS comes from the riders as they are NOW, so it shows however (and wherever) it was set.
 */
import type { CategoryProps, RiderProps } from "@/types/types";
import type { CheckInChange } from "@/stores/checkInChangesStore";
import { buildSchedule, normalizeTime } from "../schedule/Schedule";
import { categoryLabel } from "@/utils/startListDoc";
import type { TableDoc } from "@/utils/shareTable";

export type ReportSchedule = ReturnType<typeof buildSchedule>;
type T = (key: string, fallback: string) => string;

export interface StartRow { wave: number; category: string; scheduled: string; actual: string }
export interface DnsRow { wave: number; bib: number; name: string; category: string; riderId: number }

export const clockOf = (at: number | string) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

const categoriesOf = (schedule: ReportSchedule): { wave: number; time: string; category: CategoryProps }[] =>
  [...schedule.entries()]
    .sort(([a], [b]) => a - b)
    .flatMap(([wave, starts]) => [...starts.entries()].flatMap(([time, cats]) => cats.map((category) => ({ wave, time, category }))));

const ridersOf = (riders: RiderProps[], c: CategoryProps) =>
  riders.filter((r) => r.category === c.name && (r.subCategory ?? null) === (c.subCategory ?? null));

export function startRows(schedule: ReportSchedule, riders: RiderProps[]): StartRow[] {
  return categoriesOf(schedule).map(({ wave, time, category }) => {
    let actual = category.startedAt ? clockOf(category.startedAt) : "";
    // A local race keeps the GO time on its riders ("HH:MM:SS").
    if (!actual && (category.status === "running" || category.status === "finished")) {
      const first = ridersOf(riders, category).map((r) => r.timeStartRace).filter((t): t is string => !!t).sort()[0];
      actual = first ? first.slice(0, 5) : "";
    }
    return { wave, category: categoryLabel(category.name, category.subCategory), scheduled: time === "TBD" ? "" : normalizeTime(time) ?? time, actual };
  });
}

export function dnsRows(schedule: ReportSchedule, riders: RiderProps[]): DnsRow[] {
  return categoriesOf(schedule).flatMap(({ wave, category }) =>
    ridersOf(riders, category)
      .filter((r) => r.status === "DNS")
      .sort((a, b) => a.bibNumber - b.bibNumber)
      .map((r) => ({ wave, bib: r.bibNumber, name: `${r.lastName} ${r.firstName}`.trim(), category: categoryLabel(category.name, category.subCategory), riderId: r.id })));
}

/** Every change with its wave: entries logged without one take their category's. */
export function withWaves(changes: CheckInChange[], schedule: ReportSchedule): CheckInChange[] {
  const waveOf = new Map<string, number>();
  for (const { wave, category } of categoriesOf(schedule)) {
    waveOf.set(categoryLabel(category.name, category.subCategory), wave);
    if (!waveOf.has(category.name)) waveOf.set(category.name, wave);
  }
  return changes.map((c) => (c.wave ? c : { ...c, wave: (c.category && waveOf.get(c.category)) || 0 }));
}

/** The number on the wave card's warning: changes, plus DNS riders no change line mentions. */
export function reportCounts(changes: CheckInChange[], dns: DnsRow[]): Map<number, number> {
  const counts = new Map<number, number>();
  const add = (wave: number) => counts.set(wave, (counts.get(wave) ?? 0) + 1);
  changes.forEach((c) => add(c.wave));
  dns.filter((d) => !changes.some((c) => c.kind === "status" && c.bib === d.bib && c.text.endsWith("→ DNS"))).forEach((d) => add(d.wave));
  return counts;
}

export function reportDoc(
  raceName: string,
  data: { starts: StartRow[]; dns: DnsRow[]; changes: CheckInChange[] },
  kindLabel: (kind: CheckInChange["kind"]) => string,
  t: T,
): TableDoc {
  const title = `${raceName} · ${t("organizer.title", "Organizer report")}`;
  const bib = t("riderList.bib", "Bib");
  const name = t("riderList.name", "Name");
  const wave = t("riderList.wave", "Wave");
  const category = t("riderList.category", "Category");
  return {
    fileName: title,
    title,
    sections: [
      {
        title: t("organizer.starts", "Start times"),
        columns: [wave, category, t("organizer.scheduled", "Scheduled"), t("organizer.actual", "Actual")],
        rows: data.starts.map((s) => [s.wave, s.category, s.scheduled, s.actual]),
      },
      {
        title: `${t("organizer.dns", "Did not start")} (${data.dns.length})`,
        columns: [bib, name, category, wave],
        rows: data.dns.map((d) => [d.bib, d.name, d.category, d.wave]),
      },
      {
        title: `${t("organizer.changes", "Changes")} (${data.changes.length})`,
        columns: [t("organizer.time", "Time"), t("organizer.type", "Type"), bib, name, t("organizer.change", "Change"), t("organizer.by", "By")],
        rows: data.changes.map((c) => [clockOf(c.timestamp), kindLabel(c.kind), c.bib, c.riderName, c.text, c.by === "UNKNOWN" ? "" : c.by]),
      },
    ],
  };
}

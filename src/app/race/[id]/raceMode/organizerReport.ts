/**
 * The organizer's report, wave by wave: start / finish times, rider counts, and the rider events by type.
 * DNS / DNF / DSQ come from the riders as they are NOW, so they show however (and wherever) they were set.
 */
import type { CategoryProps, RiderProps } from "@/types/types";
import type { CheckInChange } from "@/stores/checkInChangesStore";
import { buildSchedule, normalizeTime } from "../schedule/Schedule";
import { categoryLabel } from "@/utils/startListDoc";
import type { DocSection, TableDoc } from "@/utils/shareTable";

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

export interface Counts { registered: number; starters: number; finishers: number; dns: number; dnf: number; dsq: number }
export const emptyCounts = (): Counts => ({ registered: 0, starters: 0, finishers: 0, dns: 0, dnf: 0, dsq: 0 });

export function countRider(into: Counts, rider: RiderProps): void {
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

/** When a wave went and ended; finish and duration only once everything in it is finished. */
export interface WaveSummary extends Counts {
  wave: number;
  scheduled: string;
  actual: string;
  finish: string;
  duration: string;
  startMs: number | null;
  finishMs: number | null;
}

export function durationText(ms: number): string {
  const s = Math.round(ms / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

const msOf = (at: unknown): number | null => {
  const ms = at == null || at === "" ? NaN : new Date(at as string | number).getTime();
  return Number.isFinite(ms) ? ms : null;
};

/** A local race keeps the GO as "HH:MM:SS" on its riders: the same day as the finish (or the one before). */
const clockBefore = (clock: string, finishMs: number): number => {
  const [h, m, sec] = clock.split(":").map(Number);
  const at = new Date(finishMs);
  at.setHours(h || 0, m || 0, sec || 0, 0);
  return at.getTime() > finishMs ? at.getTime() - 86_400_000 : at.getTime();
};

function waveTiming(categories: CategoryProps[], riders: RiderProps[], times: string[]) {
  const scheduled = times.filter((t) => t !== "TBD").map((t) => normalizeTime(t) ?? t).sort()[0] ?? "";
  const clocks = categories.flatMap((c) => ridersOf(riders, c)).map((r) => r.timeStartRace).filter((t): t is string => !!t).sort();
  const finishes = categories.map((c) => msOf(c.finishedAt));
  const done = categories.length > 0 && categories.every((c) => c.status === "finished") && finishes.every((f) => f != null);
  const finishMs = done ? Math.max(...(finishes as number[])) : null;
  const starts = categories.map((c) => msOf(c.startedAt)).filter((v): v is number => v != null);
  const startMs = starts.length ? Math.min(...starts) : finishMs != null && clocks.length ? clockBefore(clocks[0], finishMs) : null;
  const went = categories.some((c) => c.status === "running" || c.status === "finished");
  return {
    scheduled,
    actual: startMs != null ? clockOf(startMs) : went && clocks.length ? clocks[0].slice(0, 5) : "",
    finish: finishMs != null ? clockOf(finishMs) : "",
    duration: finishMs != null && startMs != null ? durationText(finishMs - startMs) : "",
    startMs,
    finishMs,
  };
}

/** One row per wave, in the order they start. */
export function waveSummaries(schedule: ReportSchedule, riders: RiderProps[]): WaveSummary[] {
  return [...schedule.entries()]
    .map(([wave, starts]) => {
      const categories = [...starts.values()].flat();
      const counts = emptyCounts();
      categories.forEach((c) => ridersOf(riders, c).forEach((r) => countRider(counts, r)));
      return { wave, ...waveTiming(categories, riders, [...starts.keys()]), ...counts };
    })
    .sort((a, b) => (a.scheduled || "99").localeCompare(b.scheduled || "99") || a.wave - b.wave);
}

export const EVENT_KINDS = ["dns", "dnf", "dsq", "added", "removed", "bib", "name", "category", "details", "status"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
export const EVENT_LABEL: Record<EventKind, string> = {
  dns: "DNS", dnf: "DNF", dsq: "DSQ", added: "Added riders", removed: "Removed riders", bib: "Bib changes",
  name: "Name changes", category: "Category changes", details: "Other changes", status: "Back to standing",
};
export const isStatusKind = (k: EventKind) => k === "dns" || k === "dnf" || k === "dsq";

/** One rider on one line: bib | name | category. A change puts "old → new" in the field that changed. */
export interface ReportEvent { kind: EventKind; wave: number; bib: string; name: string; category: string; time: string; by: string; order: number; at: string }

export function reportEvents(schedule: ReportSchedule, riders: RiderProps[], changes: CheckInChange[]): ReportEvent[] {
  const out: ReportEvent[] = [];
  for (const { wave, category } of categoriesOf(schedule)) {
    for (const r of ridersOf(riders, category)) {
      const status = String(r.status);
      if (status !== "DNS" && status !== "DNF" && status !== "DSQ") continue;
      out.push({
        kind: status.toLowerCase() as EventKind, wave, bib: String(r.bibNumber), name: `${r.lastName} ${r.firstName}`.trim(),
        category: categoryLabel(category.name, category.subCategory), time: "", by: "", order: r.bibNumber, at: "",
      });
    }
  }
  for (const c of withWaves(changes, schedule)) {
    const rider = riders.find((r) => !!c.riderUuid && r.uuid === c.riderUuid)
      ?? riders.find((r) => r.bibNumber === c.bib) ?? riders.find((r) => r.id === c.riderId);
    // DNS / DNF / DSQ are listed from the riders; a status change is only news when a rider came back.
    if (c.kind === "status" && (!c.text.endsWith("→ standing") || ["DNS", "DNF", "DSQ"].includes(String(rider?.status)))) continue;
    const category = c.category ?? (rider ? categoryLabel(rider.category, rider.subCategory) : c.text.replace(/^(Added to|Removed from) /, ""));
    const line: ReportEvent = {
      kind: c.kind, wave: c.wave, bib: String(c.bib), name: c.riderName, category,
      time: clockOf(c.timestamp), by: c.by === "UNKNOWN" ? "" : c.by, order: c.bib, at: c.timestamp,
    };
    if (c.kind === "bib") line.bib = c.text.replace(/^Bib /, "");
    if (c.kind === "name") line.name = c.text.replace(/^Name /, "");
    if (c.kind === "category") line.category = c.text;
    if (c.kind === "details") line.category = `${category} · ${c.text}`;
    out.push(line);
  }
  return out.sort((a, b) => a.order - b.order || a.at.localeCompare(b.at));
}

export interface EventBlock { wave: number; summary?: WaveSummary; events: [EventKind, ReportEvent[]][] }

/** The waves to show: every wave of the schedule, then "no wave" (0) if something has none. */
export function eventBlocks(waves: WaveSummary[], events: ReportEvent[]): EventBlock[] {
  const grouped = (list: ReportEvent[]) =>
    EVENT_KINDS.map((k): [EventKind, ReportEvent[]] => [k, list.filter((e) => e.kind === k)]).filter(([, of]) => of.length > 0);
  const known = new Set(waves.map((w) => w.wave));
  const loose = events.filter((e) => !known.has(e.wave));
  return [
    ...waves.map((w) => ({ wave: w.wave, summary: w, events: grouped(events.filter((e) => e.wave === w.wave)) })),
    ...(loose.length ? [{ wave: 0, events: grouped(loose) }] : []),
  ];
}

export const waveHeading = (wave: number, summary: WaveSummary | undefined, t: T) =>
  summary ? `${t("riderList.wave", "Wave")} ${wave}${summary.scheduled ? ` · ${summary.scheduled}` : ""}` : t("organizer.noWave", "No wave");

export function reportDoc(raceName: string, waves: WaveSummary[], events: ReportEvent[], t: T): TableDoc {
  const title = `${raceName} · ${t("organizer.title", "Organizer report")}`;
  const line = [t("riderList.bib", "Bib"), t("riderList.name", "Name"), t("riderList.category", "Category")];
  const sections: DocSection[] = [];
  for (const { wave, summary, events: kinds } of eventBlocks(waves, events)) {
    const block: DocSection[] = [];
    if (summary) {
      const done = !!summary.finish;
      block.push({
        columns: [
          t("organizer.scheduled", "Scheduled"), t("organizer.actual", "Actual"), ...(done ? [t("organizer.finish", "Finish"), t("organizer.duration", "Duration")] : []),
          t("raceReport.registered", "Registered"), t("raceReport.starters", "Starters"), t("raceReport.finishers", "Finishers"),
        ],
        rows: [[
          summary.scheduled || "—", summary.actual || "—", ...(done ? [summary.finish, summary.duration || "—"] : []),
          summary.registered, summary.starters, summary.finishers,
        ]],
      });
    }
    for (const [kind, list] of kinds) {
      const status = isStatusKind(kind);
      block.push({
        title: `${t(`organizer.event.${kind}`, EVENT_LABEL[kind])} (${list.length})`,
        columns: status ? line : [...line, t("organizer.time", "Time"), t("organizer.by", "By")],
        rows: list.map((e) => (status ? [e.bib, e.name, e.category] : [e.bib, e.name, e.category, e.time, e.by])),
        compact: true,
      });
    }
    if (block.length) block[0] = { ...block[0], group: waveHeading(wave, summary, t) };
    sections.push(...block);
  }
  return { fileName: title, title, sections };
}

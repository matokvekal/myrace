/**
 * Race Readiness (TASK-031): a lightweight, read-only list of things worth a look before the start.
 * Warnings never block anything — a single-judge or offline race is valid. Pure: callers pass the facts.
 */
import type { CategoryProps, RaceProps, RiderProps } from "@/types/types";
import { getCategoryBibIssues } from "@/utils/bibIssues";

export interface ReadinessFacts {
  race: Pick<RaceProps, "name" | "date" | "time"> | undefined;
  categories: CategoryProps[];
  riders: RiderProps[];
  raceUuid: string;
  /** Shared (server) race? Local races have no judges, sync or public page. */
  shared: boolean;
  /** Judges other than the owner; null = unknown (offline / not allowed to see). */
  judges: number | null;
  /** Published for spectators; null = unknown. */
  published: boolean | null;
  online: boolean;
  pending: number;
  notApplied: number;
}

export type ReadinessLevel = "ok" | "warn" | "info";
export interface ReadinessItem {
  key: string;
  level: ReadinessLevel;
  text: string;
}

export function raceReadiness(f: ReadinessFacts): ReadinessItem[] {
  const out: ReadinessItem[] = [];
  const add = (key: string, level: ReadinessLevel, text: string) => out.push({ key, level, text });

  const riders = f.riders.filter((r) => r.raceUuid === f.raceUuid);
  add("riders", riders.length ? "ok" : "warn", riders.length ? `${riders.length} riders` : "No riders yet");

  add("categories", f.categories.length ? "ok" : "warn", f.categories.length ? `${f.categories.length} categories` : "No categories yet");
  const noLaps = f.categories.filter((c) => !c.laps).length;
  if (noLaps) add("laps", "warn", `${noLaps} categor${noLaps > 1 ? "ies" : "y"} without laps`);

  const noStart = f.categories.filter((c) => !c.startTime && !(Number(c.heat) > 0)).length;
  add("waves", noStart ? "warn" : "ok", noStart ? `${noStart} categor${noStart > 1 ? "ies" : "y"} without a start time or wave` : "Start times set");

  const missing = [!f.race?.name && "name", !f.race?.date && "date", !f.race?.time && "start time"].filter(Boolean);
  add("settings", missing.length ? "warn" : "ok", missing.length ? `Race ${missing.join(", ")} missing` : "Race details set");

  const bibProblems = f.categories.reduce((n, c) => {
    const i = getCategoryBibIssues(c, riders, f.raceUuid);
    return n + i.noBib + i.dupBib;
  }, 0);
  if (bibProblems) add("bibs", "warn", `${bibProblems} bib problem${bibProblems > 1 ? "s" : ""} (missing or duplicate)`);

  if (!f.shared) {
    add("local", "info", "Local race: no judges, sync or public page");
    return out;
  }
  if (f.judges != null) add("judges", "info", f.judges ? `${f.judges} judge${f.judges > 1 ? "s" : ""} assigned` : "No other judges (fine for a single-judge race)");
  if (f.notApplied) add("sync", "warn", `${f.notApplied} action${f.notApplied > 1 ? "s" : ""} not applied`);
  else if (!f.online) add("sync", "info", f.pending ? `Offline · ${f.pending} waiting to sync` : "Offline (it syncs when the connection returns)");
  else add("sync", f.pending ? "warn" : "ok", f.pending ? `${f.pending} waiting to sync` : "Synced");
  if (f.published != null) add("public", f.published ? "ok" : "warn", f.published ? "Public results are available" : "Not published: spectators cannot open the results");
  return out;
}

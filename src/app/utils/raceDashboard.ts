/**
 * Judge dashboard (feature 6): which races are LIVE / UPCOMING (shown first, always all of them) and which are FINISHED
 * (below, newest first, paged), plus the compact filter. Pure presentation rules over the race list: nothing here changes
 * a race or its status.
 */
import { liveWindowExpired } from "../../shared/race/guestPolling";

export type DashStatus = "live" | "upcoming" | "finished";

export interface DashRace {
  id: number;
  uuid: string;
  name: string;
  date?: string | null;
  /** Start time "HH:MM" - orders several races of the same day. */
  time?: string | null;
  location?: string | null;
  status?: string | null;
  finalized?: unknown;
}

/** "DD/MM/YYYY" (demo/new races) or ISO → epoch ms (0 when unknown). */
export const parseRaceDate = (d: string | null | undefined): number => {
  if (!d) return 0;
  const dm = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dm) return new Date(+dm[3], +dm[2] - 1, +dm[1]).getTime();
  const t = Date.parse(d);
  return Number.isNaN(t) ? 0 : t;
};

/** A finalized race is FINISHED whatever its stored status says; running = LIVE; anything else = UPCOMING. */
export function dashStatus(r: Pick<DashRace, "status" | "finalized">): DashStatus {
  if (r.finalized || r.status === "finished") return "finished";
  return r.status === "running" ? "live" : "upcoming";
}

/** "HH:MM" -> minutes (0 when unknown). */
const minutesOf = (t: string | null | undefined): number => {
  const m = (t ?? "").match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};
// Several races on one day each keep their own tile, ordered by their start time.
const byNewest = (a: DashRace, b: DashRace) => parseRaceDate(b.date) - parseRaceDate(a.date) || minutesOf(b.time) - minutesOf(a.time) || b.id - a.id;
const bySoonest = (a: DashRace, b: DashRace) => parseRaceDate(a.date) - parseRaceDate(b.date) || minutesOf(a.time) - minutesOf(b.time) || a.id - b.id;

/**
 * NOT FINISHED: the race was never finished (Finish Race) and its 24 h LIVE window is over. An indication only: the status,
 * the race and its data are not changed.
 */
export const isNotFinished = (r: Pick<DashRace, "status" | "finalized" | "date" | "time">, now: number = Date.now()): boolean =>
  dashStatus(r) !== "finished" && liveWindowExpired({ status: r.status, date: r.date, time: r.time }, [], now);

export interface DashFilter {
  /** Empty = all three. */
  statuses: DashStatus[];
  year: number | null;
  /** 1-12 */
  month: number | null;
  name: string;
}
export const NO_FILTER: DashFilter = { statuses: [], year: null, month: null, name: "" };
export const isFiltering = (f: DashFilter) => f.statuses.length > 0 || f.year !== null || f.month !== null || f.name.trim() !== "";

export function matchesFilter(r: DashRace, f: DashFilter): boolean {
  if (f.statuses.length > 0 && !f.statuses.includes(dashStatus(r))) return false;
  const t = parseRaceDate(r.date);
  if (f.year !== null && (t === 0 || new Date(t).getFullYear() !== f.year)) return false;
  if (f.month !== null && (t === 0 || new Date(t).getMonth() + 1 !== f.month)) return false;
  const q = f.name.trim().toLowerCase();
  if (q && !r.name.toLowerCase().includes(q) && !(r.location ?? "").toLowerCase().includes(q)) return false;
  return true;
}

export interface Dashboard<T extends DashRace> {
  /** LIVE first (newest first), then UPCOMING (soonest first). */
  active: T[];
  /** FINISHED, newest first. */
  finished: T[];
}

export function organizeRaces<T extends DashRace>(races: T[], filter: DashFilter = NO_FILTER): Dashboard<T> {
  const shown = races.filter((r) => matchesFilter(r, filter));
  const live = shown.filter((r) => dashStatus(r) === "live").sort(byNewest);
  const upcoming = shown.filter((r) => dashStatus(r) === "upcoming").sort(bySoonest);
  return { active: [...live, ...upcoming], finished: shown.filter((r) => dashStatus(r) === "finished").sort(byNewest) };
}

/** Years present in the list (newest first), for the filter's year choice. */
export function yearsOf(races: DashRace[]): number[] {
  const ys = new Set<number>();
  for (const r of races) {
    const t = parseRaceDate(r.date);
    if (t) ys.add(new Date(t).getFullYear());
  }
  return [...ys].sort((a, b) => b - a);
}

/** The finished list is shown a page at a time so hundreds of races stay light. */
export const FINISHED_PAGE = 12;

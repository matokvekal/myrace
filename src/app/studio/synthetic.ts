/**
 * TV preview data: the race's real categories and start list placed at a chosen moment of the day.
 * Positions and times are invented for the preview; nothing is written anywhere. Pure.
 */
import type { SharedCategory } from "../../shared/race/state";
import type { SnapshotInput } from "../share/broadcast/core/snapshot";
import type { PublicRider } from "../share/usePublicRaceFeed";
import { categoryKey, ridersByCategory, summarizeWaves } from "../share/waves/activeWaves";
import type { RaceState } from "./api";

export const MOMENTS = ["before", "soon", "live", "final", "between", "results"] as const;
export type Moment = (typeof MOMENTS)[number];

const MIN = 60_000;
const LAP_MS = 8 * MIN;

const ilDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date(ms));
const ilTime = (ms: number) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
const toIsoDay = (raw: string | null | undefined) => {
  const dmy = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(String(raw ?? ""));
  return dmy ? `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}` : String(raw ?? "").slice(0, 10);
};

export function previewInput(state: RaceState, moment: Moment, now: number): SnapshotInput {
  const cats = state.categories.filter((c) => !c.ignored);
  const waveNumbers = [...new Set(cats.map((c) => c.heat ?? 1))].sort((a, b) => a - b);
  const first = waveNumbers[0];
  const stateOf = (heat: number): "upcoming" | "running" | "finished" => {
    if (moment === "before" || moment === "soon") return "upcoming";
    if (moment === "results") return "finished";
    if (heat !== first) return "upcoming";
    return moment === "between" ? "finished" : "running";
  };

  // On the race day itself the real start times could protect the preview: show the day as yesterday then.
  let date = state.race.date;
  if (toIsoDay(date) === ilDay(now)) date = ilDay(now - 24 * 60 * MIN);
  if (moment === "soon") date = ilDay(now + 2 * MIN);

  const categories: SharedCategory[] = cats.map((c) => {
    const heat = c.heat ?? 1;
    const s = stateOf(heat);
    const startedAt = s === "upcoming" ? null : now - (s === "running" ? 20 : 60) * MIN;
    return {
      ...c,
      heat,
      laps: c.laps || 6,
      startTime: moment === "soon" && heat === first ? ilTime(now + 2 * MIN) : c.startTime,
      status: s === "upcoming" ? null : s,
      startedAt,
      finishedAt: s === "finished" ? now - 5 * MIN : null,
    } as SharedCategory;
  });
  const byKey = new Map(categories.map((c) => [categoryKey(c.name, c.subCategory), c]));
  const place = new Map<string, number>();
  const riders: PublicRider[] = state.riders.map((r) => {
    const key = categoryKey(r.category, r.subCategory);
    const c = byKey.get(key);
    const base: PublicRider = { ...r, status: "standing", raceStatus: "upcoming", lapsCounter: 0, lapsDetails: [], timeArrive: null, position_category: 0, elapsedTimeFromStart: null } as PublicRider;
    if (!c || c.startedAt == null) return base;
    const n = place.get(key) ?? 0;
    place.set(key, n + 1);
    const total = c.laps || 6;
    const done = c.status === "finished";
    const laps = done ? total : moment === "final" ? total - 1 : Math.max(1, Math.min(2, total - 2));
    const elapsed = laps * LAP_MS + n * 7_000;
    return {
      ...base,
      status: done ? "finished" : "running",
      raceStatus: done ? "finished" : "running",
      lapsCounter: laps,
      totalLaps: total,
      position_category: n + 1,
      timeArrive: new Date(c.startedAt + elapsed).toISOString(),
      lapsDetails: Array.from({ length: laps }, (_, l) => ({
        lap: l + 1, lapTime: "", startTime: new Date(c.startedAt! + (elapsed * l) / laps).toISOString(), endTime: new Date(c.startedAt! + (elapsed * (l + 1)) / laps).toISOString(),
      })),
    } as PublicRider;
  });
  const byCat = ridersByCategory(riders);
  return {
    race: { ...state.race, date, status: moment === "results" ? "finished" : moment === "before" || moment === "soon" ? "upcoming" : "running" } as SnapshotInput["race"],
    waves: summarizeWaves(categories, byCat),
    categories,
    ridersByCat: byCat,
    categoriesByKey: byKey,
    approvals: new Map(),
    resultsApproval: null,
    clockOffsetMs: 0,
    freshness: "fresh",
    updatedAt: now,
  };
}

/**
 * DEVELOPMENT ONLY — synthetic race data for the TV preview. Deterministic: the same step always gives the same race, so
 * Classic and Modern (and the three animation modes) can be compared on identical data. Every name is invented.
 */
import type { SharedCategory, SharedRace } from "../../../../shared/race/state";
import type { CategoryApprovalView } from "../../../../shared/race/approval";
import type { PublicRider } from "../../usePublicRaceFeed";

/** "finish": the categories reach the line one after another, rider by rider. */
export type SimPhase = "live" | "finish" | "before" | "between" | "finished";

export const SIM_LAPS = 8;
/** Steps of one simulated run: laps 1…8, two steps on the finish, then it starts again. */
export const SIM_STEPS = 10;
/** The finish scenario: a category starts crossing the line 3 steps after the one before it. */
export const finishSteps = (count: number) => count * 3 + 12;

const CATS = [
  ["Men Elite", "#DC143C"], ["Women Elite", "#1E90FF"], ["Men U23", "#32CD32"], ["Junior Men", "#FF8C00"], ["Junior Women", "#8A2BE2"],
  ["Men Masters 30-39", "#FFD700"], ["Men Masters 40-49", "#40E0D0"], ["מאסטרס נשים", "#FF69B4"], ["Men Masters 50-59", "#D2691E"],
];
const NAMES = [
  ["Noam", "Vaknin"], ["Luca", "Moreau"], ["שירה", "פרידמן"], ["Tamar", "Shapiro"], ["Oren", "Katz"], ["Maya", "Lindqvist"], ["יונתן", "בן דוד"],
  ["Adam", "Rosenberg-Feldman"], ["Sofia", "Rossi"], ["Erik", "Golan"], ["Yael", "Levi"], ["Itai", "Mizrahi"],
];
const TEAMS = ["Carmel Riders", "Negev Cycling", "Galil MTB", "Velo North", "Jerusalem Wheels", "אופני השרון"];

const pad = (n: number) => String(n).padStart(2, "0");
const hms = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
const hash = (a: number, b: number, c: number) => Math.abs((a * 73856093) ^ (b * 19349663) ^ (c * 83492791));

/** Finishing order after `step` laps: a scripted story per category (new leader, podium swap, a two-place gain…). */
export function orderAt(category: number, step: number, size = NAMES.length): number[] {
  const order = Array.from({ length: size }, (_, i) => i);
  const swap = (a: number, b: number) => ([order[a], order[b]] = [order[b], order[a]]);
  for (let s = 1; s <= step; s++) {
    const move = (s + category) % 5;
    if (move === 1) swap(0, 1); // new leader
    if (move === 2) swap(2, 3); // podium change
    if (move === 3) order.splice(3, 0, ...order.splice(5, 1)); // two places gained
    if (move === 4) swap(4, 5);
  }
  return order;
}

/** Gaps between neighbours (ms): some steps put two riders within a couple of seconds, or close a gap. */
export function gapsAt(category: number, step: number, size = NAMES.length): number[] {
  return Array.from({ length: size }, (_, i) => {
    if (i === 0) return 0;
    const move = (step + category) % 5;
    if (i === 1 && move === 0) return 1_400; // battle for 1st
    if (i === 3 && move === 1) return 2_200; // battle for the podium
    if (i === 4 && move === 2) return 14_000;
    if (i === 4 && move === 3) return 7_000; // closing
    return 6_000 + (hash(category + 1, step + 1, i) % 14) * 1_000;
  });
}

export interface SimRace {
  race: Partial<SharedRace>;
  categories: SharedCategory[];
  riders: PublicRider[];
  approvals: Map<string, CategoryApprovalView>;
}

export function simRace(count: number, phase: SimPhase, step: number, origin: number, run = 0): SimRace {
  const n = Math.min(CATS.length, Math.max(1, count));
  const categories: SharedCategory[] = [];
  const riders: PublicRider[] = [];
  const lapMs = 3 * 60_000;
  const startedAt = origin - 12 * 60_000;
  for (let ci = 0; ci < n; ci++) {
    const [name, color] = CATS[ci];
    const wave = phase === "live" || phase === "finish" ? 1 : ci < Math.ceil(n / 2) ? 1 : 2;
    const state = phase === "finished" || (phase === "between" && wave === 1) ? "finished" : phase === "live" || phase === "finish" ? "running" : "upcoming";
    const done = state === "finished";
    // Finish scenario: how far this category's finish has progressed, and how many riders are over the line.
    const into = step - ci * 3;
    const over = phase === "finish" ? Math.max(0, Math.min(NAMES.length, into * 2)) : 0;
    const laps = done ? SIM_LAPS : state === "upcoming" ? 0 : phase === "finish" ? (into > -2 ? SIM_LAPS - 1 : SIM_LAPS - 2) : Math.min(SIM_LAPS, step + 1);
    const clock = (offsetMin: number) => new Date(origin + offsetMin * 60_000).toTimeString().slice(0, 5);
    categories.push({
      uuid: `sim-c${ci}-${run}`, raceUuid: "sim", name, subCategory: null, laps: SIM_LAPS, color, heat: wave,
      startTime: state === "upcoming" ? clock(12 + (wave - 1) * 8) : clock(-12), status: state, startedAt: state === "upcoming" ? null : startedAt,
      finishedAt: done ? startedAt + (SIM_LAPS + 1) * lapMs : null, ignored: false, importOrder: ci, isConnected: null, linkedFinish: null,
      linkGroup: null, rule80: false, ruleLapped: false, bibColor: null, bibTextColor: null,
    });
    const fixed = done || phase === "finish";
    const order = orderAt(ci, fixed ? SIM_LAPS : step);
    const gaps = gapsAt(ci, fixed ? SIM_LAPS : step);
    let behind = 0;
    order.forEach((who, place) => {
      behind += gaps[place];
      const [firstName, lastName] = NAMES[(who + ci * 3) % NAMES.length];
      const lapped = place >= order.length - 2;
      const crossed = place < over;
      const own = phase === "finish" ? (crossed ? SIM_LAPS - (lapped ? 1 : 0) : Math.max(0, laps - (lapped ? 1 : 0))) : Math.max(0, laps - (lapped ? 1 : 0));
      const elapsed = own * lapMs + behind;
      const finished = done || crossed || (state === "running" && laps >= SIM_LAPS);
      riders.push({
        uuid: `sim-${ci}-${who}-${run}`, raceUuid: "sim", bibNumber: 100 * (ci + 1) + who + 1, firstName, lastName, category: name, subCategory: null,
        team: TEAMS[(who + ci) % TEAMS.length], flag: "il", heat: wave,
        status: state === "upcoming" ? "standing" : finished ? "finished" : "running",
        raceStatus: state === "upcoming" ? "upcoming" : finished ? "finished" : "running",
        lapsCounter: own, totalLaps: SIM_LAPS, position_category: own ? place + 1 : 0, position_race: 0,
        timeArrive: own ? new Date(startedAt + elapsed).toISOString() : null,
        elapsedTimeFromStart: own ? hms(elapsed) : null,
        lapsDetails: Array.from({ length: own }, (_, l) => ({
          lap: l + 1, lapTime: "", startTime: new Date(startedAt + (elapsed * l) / own).toISOString(), endTime: new Date(startedAt + (elapsed * (l + 1)) / own).toISOString(),
        })),
      } as PublicRider);
    });
  }
  const approved =
    phase === "finished"
      ? categories.slice(0, Math.max(1, n - 1))
      : phase === "finish"
        ? categories.filter((_, ci) => ci === 0 && step >= 9) // the first category gets its approval a little later
        : categories.filter((c) => c.status === "finished");
  return {
    race: {
      uuid: "sim", name: "SIMULATION · Carmel Forest XC", date: new Date(origin).toISOString().slice(0, 10), location: "Ben Shemen Forest",
      status: phase === "finished" ? "finished" : phase === "before" ? "upcoming" : "running", leaderFinishAll: true, image: "",
    },
    categories,
    riders,
    approvals: new Map(approved.map((c) => [c.uuid, { categoryUuid: c.uuid, status: "approved", approvedAt: new Date(origin).toISOString() } as CategoryApprovalView])),
  };
}

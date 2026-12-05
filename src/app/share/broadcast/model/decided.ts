/**
 * Which categories are still a fight for the top N, from the public LIVE ranking (presentation only: nothing here
 * ranks a rider, changes a status or publishes a result). Pure and derived on every update, so a correction puts a
 * category straight back into LIVE.
 *
 * DETERMINED: the top N (fewer when fewer riders are eligible) are all on the line for good (finished, or removed by
 * the 80% / LAPPED rules), and nobody still on course has the laps to pass the Nth of them. Someone with as many laps
 * as the Nth and still riding could add one more and pass; someone with fewer can at best equal them, later.
 */
import { activeWaves } from "../../waves/activeWaves";
import type { LiveEntry } from "../../live/liveRanking";
import { livePanels, type LivePanel } from "./livePanels";
import type { BroadcastSnapshot } from "../core/types";

export const DEFAULT_TOP_N = 5;
export const MIN_TOP_N = 3;
export const MAX_TOP_N = 10;

export interface CategoryFight extends LivePanel {
  /** The places in question: the first min(N, eligible) of the classification that have a position. */
  top: LiveEntry[];
  decided: boolean;
  /** The leader's laps left (0 = the leader finished). */
  lapsToGo: number;
  /** Still open, and on its last lap or finishing. */
  finishing: boolean;
}

const settled = (e: LiveEntry) => e.finished || e.removed;

export function fightOf(panel: LivePanel, topN: number): CategoryFight {
  const eligible = panel.ranking.filter((e) => e.group !== "out");
  const need = Math.min(topN, eligible.length);
  const top = eligible.slice(0, need).filter((e) => e.position != null);
  const closed = panel.category.status === "finished";
  const nth = top[need - 1];
  const decided =
    need > 0 &&
    (closed ? top.length > 0 : !!nth && top.every(settled) && eligible.slice(need).every((e) => settled(e) || e.laps < nth.laps));
  const leader = eligible[0];
  const laps = panel.category.laps ?? 0;
  const lapsToGo = leader?.finished ? 0 : laps > 0 ? Math.max(0, laps - (leader?.laps ?? 0)) : Number.MAX_SAFE_INTEGER;
  return { ...panel, top, decided, lapsToGo, finishing: !decided && lapsToGo <= 1 };
}

const started = (p: LivePanel) => p.category.status === "running" || p.category.status === "finished" || p.category.startedAt != null;
const topNOf = (s: BroadcastSnapshot) => s.topN ?? DEFAULT_TOP_N;

/** Every started category whose top N is settled, in wave and category order. */
export function decidedCategories(s: BroadcastSnapshot): CategoryFight[] {
  const waves = s.waves.filter((w) => w.state !== "upcoming");
  return livePanels(waves, s.categoriesByKey).filter(started).map((p) => fightOf(p, topNOf(s))).filter((f) => f.decided);
}

/** The running waves' categories still open, closest to the finish first (otherwise the usual order). */
export function competitivePanels(s: BroadcastSnapshot): CategoryFight[] {
  return livePanels(activeWaves(s.waves), s.categoriesByKey)
    .map((p) => fightOf(p, topNOf(s)))
    .filter((f) => !f.decided)
    .sort((a, b) => Number(b.finishing) - Number(a.finishing) || a.lapsToGo - b.lapsToGo);
}

/** LIVE airs while a wave runs, unless every category in it is settled. */
export function liveOpen(s: BroadcastSnapshot): boolean {
  const active = activeWaves(s.waves);
  return active.length > 0 && (competitivePanels(s).length > 0 || livePanels(active, s.categoriesByKey).length === 0);
}

/** What the TOP N presentation shows: the category just decided, else (nothing left to fight for) all of them. */
export function topResultsList(s: BroadcastSnapshot): CategoryFight[] {
  const all = decidedCategories(s);
  return s.announce ? all.filter((f) => f.category.uuid === s.announce) : all;
}

export const topResultsEligible = (s: BroadcastSnapshot) =>
  !!s.announce || (s.phase !== "finished" && competitivePanels(s).length === 0 && decidedCategories(s).length > 0);

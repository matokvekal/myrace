/**
 * What each Modern scene shows, page by page — pure, from the public snapshot and the screen geometry. The rundown and
 * the stage read the same list, so the sidebar can never disagree with the screen. Rider fields are never paged: each
 * category shows its leaders only; only categories (and waves) take more pages.
 */
import type { SharedCategory } from "../../../../shared/race/state";
import { activeWaves, type WaveSummary } from "../../waves/activeWaves";
import { panelPages } from "../BroadcastLiveByCategory";
import { livePanels, type LivePanel } from "../model/livePanels";
import { isApproved, publishedResultCategories } from "../model/results";
import { competitivePanels, topResultsList, type CategoryFight } from "../model/decided";
import type { BroadcastSnapshot, SceneId } from "../core/types";
import { panelsPerPage, type Shell } from "./shell";

export type ModernPage =
  | { kind: "live"; panels: LivePanel[]; total: number }
  | { kind: "overall"; wave: WaveSummary }
  | { kind: "results"; categories: SharedCategory[] }
  | { kind: "schedule"; waves: WaveSummary[] }
  | { kind: "waveResults"; categories: SharedCategory[]; wave: WaveSummary }
  | { kind: "top"; fight: CategoryFight }
  | { kind: "single" };

/** Results follow the same limit as LIVE: at most three categories, fewer on a small screen. */
export const resultsPerPage = (s: Shell) => panelsPerPage(3, s);

/** Height of a schedule card (design units): head + its category lines. */
export const scheduleColumns = (s: Shell) => (s.stageW >= 1200 ? 3 : s.stageW >= 640 ? 2 : 1);
export const scheduleCardHeight = (w: WaveSummary, s: Shell) => 72 + Math.ceil(Math.max(1, w.categories.length) / scheduleColumns(s)) * 36;

export function schedulePages(waves: WaveSummary[], s: Shell): WaveSummary[][] {
  const pages: WaveSummary[][] = [];
  let cur: WaveSummary[] = [];
  let used = 0;
  for (const w of waves) {
    const h = scheduleCardHeight(w, s) + s.gap;
    if (cur.length && used + h > s.stageH) {
      pages.push(cur);
      cur = [];
      used = 0;
    }
    cur.push(w);
    used += h;
  }
  if (cur.length) pages.push(cur);
  return pages;
}

const chunk = <T,>(list: T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));

export function scenePages(id: SceneId, snap: BroadcastSnapshot, s: Shell, opts: { overall?: boolean; /** Automatic mode: only categories still open, closest to the finish first. */ priority?: boolean } = {}): ModernPage[] {
  const single: ModernPage[] = [{ kind: "single" }];
  if (id === "liveStandings") {
    const active = activeWaves(snap.waves);
    if (opts.overall) return active.length ? active.map((wave) => ({ kind: "overall" as const, wave })) : single;
    const panels = opts.priority ? competitivePanels(snap) : livePanels(active, snap.categoriesByKey);
    const pages = panelPages(panels, panelsPerPage(panels.length, s));
    return pages.length ? pages.map((p) => ({ kind: "live" as const, panels: p, total: panels.length })) : single;
  }
  if (id === "topResults") {
    const list = topResultsList(snap);
    return list.length ? list.map((fight) => ({ kind: "top" as const, fight })) : single;
  }
  if (id === "finalResults") {
    const cats = publishedResultCategories(snap.categories, snap.ridersByCat, snap.approvals, snap.phase === "finished");
    return cats.length ? panelPages(cats, resultsPerPage(s)).map((categories) => ({ kind: "results" as const, categories })) : single;
  }
  if (id === "raceOverview") {
    const pages = schedulePages(snap.waves, s);
    return pages.length ? pages.map((waves) => ({ kind: "schedule" as const, waves })) : single;
  }
  if (id === "waveResults") {
    const wave = snap.lastFinishedWave;
    const approved = (wave?.categories ?? []).filter((c) => isApproved(snap.approvals, c.uuid));
    return wave && approved.length ? chunk(approved, resultsPerPage(s)).map((categories) => ({ kind: "waveResults" as const, categories, wave })) : single;
  }
  return single;
}

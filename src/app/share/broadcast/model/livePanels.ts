/**
 * LIVE by category, as data: one entry per category of the running wave(s), ranked by the LIVE rule
 * (live/liveRanking.ts, "category" mode). Shared by every Race TV layout — layouts only present it.
 */
import type { SharedCategory } from "../../../../shared/race/state";
import { categoryKey, type WaveSummary } from "../../waves/activeWaves";
import { rankLive, type LiveEntry } from "../../live/liveRanking";
import type { PublicRider } from "../../usePublicRaceFeed";

export interface LivePanel {
  category: SharedCategory;
  waveKey: string;
  ranking: LiveEntry[];
  /** Riders who crossed the line at least once (have a position). */
  racing: number;
  total: number;
  /** Set by automatic mode (model/decided.ts): on the last lap or finishing. */
  finishing?: boolean;
}

export function livePanels(active: WaveSummary[], categoriesByKey: Map<string, SharedCategory>): LivePanel[] {
  return active.flatMap((w) => {
    const byCat = new Map<string, PublicRider[]>();
    for (const r of w.riders) {
      const k = categoryKey(r.category, r.subCategory);
      (byCat.get(k) ?? byCat.set(k, []).get(k)!).push(r);
    }
    return w.categories
      .map((c) => {
        const riders = byCat.get(categoryKey(c.name, c.subCategory)) ?? [];
        const ranking = rankLive(riders, categoriesByKey, "category");
        return { category: c, waveKey: w.key, ranking, racing: ranking.filter((e) => e.position != null).length, total: riders.length };
      })
      .filter((p) => p.total > 0);
  });
}

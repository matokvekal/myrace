/**
 * Modern ticker content: the shared facts (core/ticker.ts) plus lap updates of the running categories and the winners of
 * APPROVED categories — verified results only, nothing about a rider that the judges have not approved. Sponsor lines
 * stay last.
 */
import { categoryLabel } from "../../waves/activeWaves";
import { livePanels } from "../model/livePanels";
import { categoryResult, isApproved } from "../model/results";
import { buildTicker } from "../core/ticker";
import type { BroadcastConfig, BroadcastSnapshot, TickerItem } from "../core/types";
import { finalLapRiders, lapContext } from "./story";

export function modernTicker(s: BroadcastSnapshot, config: BroadcastConfig, sponsorLines: string[] = []): TickerItem[] {
  if (!config.ticker.enabled) return [];
  const shared = buildTicker(s, config, sponsorLines);
  const items: TickerItem[] = [];
  const categories = s.activeWaves.flatMap((w) => w.categories);
  const final = finalLapRiders(categories, s.ridersByCat, s.race.leaderFinishAll !== false);
  for (const p of livePanels(s.activeWaves, s.categoriesByKey)) {
    const lap = lapContext(p.category, p.ranking, final);
    const leader = p.ranking[0]?.position === 1 ? p.ranking[0].rider : null;
    const name = leader ? [leader.firstName, leader.lastName].filter(Boolean).join(" ") : null;
    if (lap) items.push({ id: `lap-${p.category.uuid}`, text: [categoryLabel(p.category), lap.label, name && `${lap.state === "finished" ? "winner on the line" : "leader"}: ${name} (provisional)`].filter(Boolean).join(" · ") });
  }
  for (const c of s.categories) {
    if (!isApproved(s.approvals, c.uuid)) continue;
    const winner = categoryResult(c, s.ridersByCat, s.approvals).podium?.[0];
    if (winner) items.push({ id: `win-${c.uuid}`, text: `${categoryLabel(c)} winner (approved): ${[winner.firstName, winner.lastName].filter(Boolean).join(" ")}` });
  }
  const ads = shared.filter((i) => i.id.startsWith("ad-"));
  return [...items, ...shared.filter((i) => !i.id.startsWith("ad-")), ...ads];
}

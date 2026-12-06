import { categoryLabel, waveLabel } from "../../waves/activeWaves";
import type { BroadcastConfig, BroadcastSnapshot, TickerItem } from "./types";

/**
 * Ticker messages. Built ONLY from facts already in the public snapshot (no result, ranking or approval
 * is invented, nothing stale is repeated): the race status, waves on course, completed waves, the next
 * start, results the judges approved, the event itself, plus the fixed messages of the config (the
 * configurable sponsor/advertising text — kept last, never mixed into the facts).
 */
export function buildTicker(s: BroadcastSnapshot, config: BroadcastConfig, sponsorLines: string[] = []): TickerItem[] {
  if (!config.ticker.enabled) return [];
  const items: TickerItem[] = [];
  const finished = s.phase === "finished";
  if (finished) items.push({ id: "finished", text: s.resultsApproval ? "Race finished · results are OFFICIAL" : "Race finished · results are provisional" });
  for (const w of s.activeWaves) items.push({ id: `run-${w.key}`, text: `${waveLabel(w.key)} on course · ${w.onCourse} riders` });
  if (!finished) {
    for (const w of s.waves) if (w.state === "finished") items.push({ id: `done-${w.key}`, text: `${waveLabel(w.key)} completed` });
    if (s.nextWave?.scheduledStart) items.push({ id: `next-${s.nextWave.key}`, text: `Next: ${waveLabel(s.nextWave.key)} at ${s.nextWave.scheduledStart}` });
    const approved = s.categories.filter((c) => s.approvals.get(c.uuid)?.status === "approved");
    if (approved.length) items.push({ id: "approved", text: `Approved results: ${approved.map(categoryLabel).join(" · ")}` });
  }
  const event = [s.race.name, s.race.location, s.race.date].filter(Boolean).join(" · ");
  if (event) items.push({ id: "event", text: event });
  config.ticker.messages.forEach((text, i) => items.push({ id: `msg-${i}`, text }));
  // Advertising (TV_TICKER placement) last: sponsor lines never mix with the race facts.
  sponsorLines.forEach((text, i) => items.push({ id: `ad-${i}`, text }));
  return items;
}

import { waveLabel } from "../../waves/activeWaves";
import type { BroadcastConfig, BroadcastSnapshot, TickerItem } from "./types";

/**
 * Ticker messages. Built ONLY from facts already in the public snapshot (no result, ranking or approval is invented):
 * waves started / finished, the next start, the race status, plus the fixed messages of the config.
 */
export function buildTicker(s: BroadcastSnapshot, config: BroadcastConfig): TickerItem[] {
  if (!config.ticker.enabled) return [];
  const items: TickerItem[] = [];
  if (s.phase === "finished") items.push({ id: "finished", text: s.resultsApproval ? "Race finished · results are OFFICIAL" : "Race finished · results are provisional" });
  for (const w of s.activeWaves) items.push({ id: `run-${w.key}`, text: `${waveLabel(w.key)} on course · ${w.onCourse} riders` });
  if (s.lastFinishedWave && s.phase !== "finished") items.push({ id: `done-${s.lastFinishedWave.key}`, text: `${waveLabel(s.lastFinishedWave.key)} finished` });
  if (s.nextWave?.scheduledStart) items.push({ id: `next-${s.nextWave.key}`, text: `Next: ${waveLabel(s.nextWave.key)} at ${s.nextWave.scheduledStart}` });
  config.ticker.messages.forEach((text, i) => items.push({ id: `msg-${i}`, text }));
  return items;
}

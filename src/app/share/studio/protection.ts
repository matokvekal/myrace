/**
 * Race information always wins: the moments when no full-screen advertisement and no Rider Spotlight may
 * cover the race. Pure, from the public snapshot only. Applied on every screen, with or without Studio
 * content; an organizer can only lengthen the windows (shared/broadcast/studio.ts).
 */
import type { Guards } from "../../../shared/broadcast/studio";
import { scheduledStartMs } from "../../../shared/race/guestPolling";
import type { BroadcastSnapshot } from "../broadcast/core/types";
import { finalLapRiders } from "../broadcast/modern/story";
import { categoryKey, isFinishedRider, isOnCourse } from "../waves/activeWaves";

export type Protection = "stale" | "start_soon" | "just_started" | "final_laps" | "just_finished";

/** A start that is this late is no longer "about to happen". */
const LATE_START_MS = 30 * 60_000;
const HHMM = /^\d{1,2}:\d{2}/;

/** `now` = the server's clock (device clock + the feed's offset). */
export function protection(s: BroadcastSnapshot, guards: Guards, now: number): Protection | null {
  if (s.freshness !== "fresh" && s.phase !== "finished") return "stale";
  for (const c of s.categories) {
    if (c.ignored) continue;
    if (c.finishedAt != null && now - c.finishedAt >= 0 && now - c.finishedAt < guards.finishSec * 1000) return "just_finished";
    if (c.status === "running" && c.startedAt != null && now - c.startedAt < guards.afterGoMin * 60_000) return "just_started";
  }
  if (s.phase === "finished") return null;
  for (const c of s.categories) {
    if (c.ignored || c.startedAt != null || c.status === "running" || c.status === "finished") continue;
    if (!HHMM.test(String(c.startTime ?? ""))) continue;
    const at = scheduledStartMs({ date: s.race.date, time: null }, [{ startTime: c.startTime }]);
    if (at != null && now >= at - guards.beforeMin * 60_000 && now < at + LATE_START_MS) return "start_soon";
  }
  const running = s.categories.filter((c) => !c.ignored && c.status === "running");
  if (!running.length) return null;
  if (finalLapRiders(running, s.ridersByCat, s.race.leaderFinishAll !== false).size > 0) return "final_laps";
  const finishing = running.some((c) => {
    const riders = s.ridersByCat.get(categoryKey(c.name, c.subCategory)) ?? [];
    return riders.some(isFinishedRider) && riders.some(isOnCourse);
  });
  return finishing ? "final_laps" : null;
}

/**
 * Spectator page refresh rule (0.3.4). Pure, so it is tested on its own.
 *
 *  - About every 30 s while a wave is RUNNING.
 *  - Every 5 min while the race day is still open but nothing runs (between waves),
 *    so a spectator sees the next wave start without keeping a fast poll.
 *  - Nothing once guest polling is closed (race finished, or 24 h after its start —
 *    shared/race/guestPolling.ts, also enforced by the server with 410).
 *  - 2.0: about every 10 s while a wave is RUNNING and the LIVE tab is open (`liveTab`);
 *    every other tab keeps the rule above. LIVE tab with no wave running: 30 s (not 5 min).
 *  - RESULTS tab or TV (`results`) with no wave running: 60 s (approvals of a finished wave).
 * The page pauses while the tab is hidden and revalidates when it comes back.
 * Anonymous spectators never open a WebSocket.
 */
import { guestPollingOpen } from "../../shared/race/guestPolling";

export const PUBLIC_REFRESH_RUNNING_MS = 30_000;
export const PUBLIC_REFRESH_IDLE_MS = 5 * 60_000;
/** 2.0: LIVE tab open while a wave runs. */
export const PUBLIC_REFRESH_LIVE_MS = 10_000;
/**
 * Hotfix 2026-11-23: after a 429 (public API limit per IP, 120/min — many phones behind one venue
 * Wi-Fi / carrier NAT) the next automatic poll waits one full limit window instead of 10 s.
 */
export const PUBLIC_RATE_LIMITED_MS = 60_000;
/** A manual Refresh is ignored when the last request is younger than this. */
export const PUBLIC_MANUAL_REFRESH_MIN_MS = 10_000;
/** Returning to the tab refreshes only when the data is older than this. */
export const PUBLIC_FOCUS_REVALIDATE_MIN_MS = 15_000;
/**
 * 1.2.1: a FINISHED race (guest polling closed) open on RESULTS or TV checks only its lastSeq this
 * often (`GET /public/races/:token/seq`, one row) and reloads the race when it moved: an approval,
 * its withdrawal or an amendment. Paused while hidden; checked again on return.
 */
export const PUBLIC_RESULTS_STATUS_MS = 60_000;

interface RaceLike { status?: string | null; date?: string | null; time?: string | null; createdAt?: string | null }
interface CategoryLike { status?: string | null; startTime?: string | null }

/** ms until the next automatic refresh, or null when the page should not poll. */
export function publicRefreshDelay(
  pollingOpen: boolean | undefined,
  race: RaceLike | null | undefined,
  categories: CategoryLike[],
  now = Date.now(),
  opts: { liveTab?: boolean; results?: boolean } = {},
): number | null {
  if (!pollingOpen || !race || !guestPollingOpen(race, categories, now)) return null;
  // LIVE tab waiting for a wave: 30 s, so the wave's GO shows up within half a minute
  // (5 min left spectators on "No Active Wave" long after the start).
  // RESULTS / TV between waves: every minute, so a wave's approval shows up without a reload.
  if (!categories.some((c) => c.status === "running")) return opts.liveTab ? PUBLIC_REFRESH_RUNNING_MS : opts.results ? PUBLIC_RESULTS_STATUS_MS : PUBLIC_REFRESH_IDLE_MS;
  return opts.liveTab ? PUBLIC_REFRESH_LIVE_MS : PUBLIC_REFRESH_RUNNING_MS;
}

export type ShareTab = "race" | "results" | "live";

/**
 * `?tab=` of a shared link. LIVE is the default (a link without `?tab`); `results` opens RESULTS,
 * `race` RACE. A 0.3.2 Board link (`?tab=board`, the race-progress screen) opens RACE.
 */
export const shareTabFromParam = (p: string | null): ShareTab =>
  p === "results" ? "results" : p === "race" || p === "board" ? "race" : "live";

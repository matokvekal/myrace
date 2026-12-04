/**
 * Rider Spotlight data — pure. Race facts come ONLY from the public feed (position, gap, laps, status, team, flag, lap
 * times). Photo, biography and achievements have no data source yet: they are optional inputs, empty unless a future
 * `SpotlightSource` supplies them. Nothing about a rider is ever invented here.
 */
import type { SharedCategory } from "../../../../shared/race/state";
import type { LiveEntry } from "../../live/liveRanking";
import type { LivePanel } from "../model/livePanels";
import type { PublicRider } from "../../usePublicRaceFeed";

export interface SpotlightContent {
  photoUrl?: string;
  biography?: string;
  achievements?: { title: string; year?: string }[];
  /** Marks placeholder content (development demo only), shown as "SAMPLE". */
  sample?: boolean;
}

export type SpotlightSource = (rider: PublicRider) => SpotlightContent | null;
export const NO_SPOTLIGHT_CONTENT: SpotlightSource = () => null;

export interface SpotlightSubject {
  entry: LiveEntry;
  category: SharedCategory;
  /** A selected rider whose category has not started yet ("Rider to watch"). */
  upcoming?: { startTime: string | null };
}

/** Who may be featured: each running category's current leader, in category order. */
export const spotlightSubjects = (panels: LivePanel[]): SpotlightSubject[] =>
  panels.flatMap((p) => (p.ranking[0]?.position === 1 ? [{ entry: p.ranking[0], category: p.category }] : []));

/** Last and fastest lap from the recorded crossings (ms), or null when none can be measured. */
export function lapTimes(rider: PublicRider): { lastMs: number | null; bestMs: number | null } {
  const laps = [...(rider.lapsDetails ?? [])]
    .sort((a, b) => (a.lap ?? 0) - (b.lap ?? 0))
    .filter((l) => !l.recovered) // an estimated passage is not a measured lap
    .map((l) => Date.parse(String(l.endTime)) - Date.parse(String(l.startTime)))
    .filter((ms) => Number.isFinite(ms) && ms > 0);
  return { lastMs: laps.length ? laps[laps.length - 1] : null, bestMs: laps.length ? Math.min(...laps) : null };
}

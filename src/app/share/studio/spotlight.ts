/**
 * Who the Rider Spotlight features. While a wave runs: each category's current leader. Before the first
 * start and between waves: the riders the organizer selected, of categories still to start. Photo, text
 * and achievements come only from a published profile with valid consent (the server sends no other).
 */
import type { BroadcastPayload } from "../../../shared/broadcast/studio";
import type { BroadcastSnapshot } from "../broadcast/core/types";
import { livePanels } from "../broadcast/model/livePanels";
import { spotlightSubjects, type SpotlightSource, type SpotlightSubject } from "../broadcast/modern/spotlightModel";
import { categoryKey, categoryState, isOutRider } from "../waves/activeWaves";
import { mediaSrc } from "./adSource";

export const studioSpotlightOn = (p: BroadcastPayload | null) => !!p?.settings && (p.settings.leaders || p.settings.selected);

export function featuredRiders(s: BroadcastSnapshot, payload: BroadcastPayload | null, screenSetting: boolean): SpotlightSubject[] {
  if (s.activeWaves.length) {
    return screenSetting || payload?.settings?.leaders ? spotlightSubjects(livePanels(s.activeWaves, s.categoriesByKey)) : [];
  }
  if (!payload?.settings?.selected || (s.phase !== "before" && s.phase !== "between")) return [];
  const byUuid = new Map(
    s.categories
      .filter((c) => !c.ignored && categoryState(c) === "upcoming")
      .flatMap((c) => (s.ridersByCat.get(categoryKey(c.name, c.subCategory)) ?? []).map((rider) => [rider.uuid, { rider, category: c }] as const)),
  );
  return payload.riders.flatMap((link): SpotlightSubject[] => {
    const found = link.selected ? byUuid.get(link.riderUuid) : undefined;
    if (!found || isOutRider(found.rider)) return [];
    const { rider, category } = found;
    return [{
      category,
      upcoming: { startTime: category.startTime },
      entry: {
        uuid: link.riderUuid, rider, category, group: "waiting", position: null, laps: 0, totalLaps: category.laps || null,
        elapsedMs: null, gap: { kind: "none" }, status: "NOT STARTED", finished: false, removed: false,
      },
    }];
  });
}

/** Profile content by race rider; `fallback` = the screen's own source (development sample). */
export function profileSource(payload: BroadcastPayload | null, fallback: SpotlightSource): SpotlightSource {
  if (!payload?.riders.length) return fallback;
  const byUuid = new Map(payload.riders.map((r) => [r.riderUuid, r]));
  return (rider) => {
    const p = rider.uuid ? byUuid.get(rider.uuid) : undefined;
    return p ? { photoUrl: mediaSrc(p.photoUrl), biography: p.biography, achievements: p.achievements } : fallback(rider);
  };
}

/** Studio advertisements → the existing advertising engine's configuration. Pure. */
import type { BroadcastPayload } from "../../../shared/broadcast/studio";
import { ADVERTISING_DISABLED, DEFAULT_INTERLUDE } from "../advertising/source";
import type { AdvertisingConfig, Campaign } from "../advertising/types";

const SERVER = String(import.meta.env.VITE_SERVER_URL ?? "").replace(/\/$/, "");
/** Media is served by the API: "/api/v1/media/…" on the same site, or on the configured server. */
export const mediaSrc = (url: string | undefined) => (url?.startsWith("/") ? SERVER + url : url);

/** null = no Studio advertising: the screen keeps its normal source. */
export function studioAdvertising(payload: BroadcastPayload | null): AdvertisingConfig | null {
  if (!payload?.settings || !payload.ads.length) return null;
  const campaigns: Campaign[] = payload.ads.map((a) => ({
    id: a.id,
    advertiser: a.name,
    scope: { kind: "global" }, // the payload already belongs to this race
    placements: a.placements,
    creatives: [{ id: a.id, kind: a.kind, src: mediaSrc(a.src), text: a.text, alt: a.name, durationMs: a.durationSec * 1000 }],
    ...(a.minIntervalMin ? { minIntervalMs: a.minIntervalMin * 60_000 } : {}),
    // Local calendar days of the screen; the end day is included.
    ...(a.startsOn ? { startsAt: `${a.startsOn}T00:00:00` } : {}),
    ...(a.endsOn ? { endsAt: `${a.endsOn}T23:59:59` } : {}),
  }));
  return {
    ...ADVERTISING_DISABLED,
    enabled: true,
    campaigns,
    interlude: { ...DEFAULT_INTERLUDE, intervalMs: payload.settings.breakEveryMin * 60_000, maxDurationMs: 30_000, preloadTimeoutMs: 8_000 },
  };
}

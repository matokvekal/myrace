import { PLACEMENTS } from "./placements";
import { validateCreative } from "./safety";
import type { AdContext, AdvertisingConfig, Campaign, CampaignScope, PlacementId, RacePhase, SelectedCreative } from "./types";

/**
 * Campaign selection & rotation — pure, no timers, no I/O. Screens never call it directly: AdSlot / the
 * interlude engine do, with the provider's config and context.
 *
 * Rules:
 *  - central switch off, placement switched off, or nothing configured → nothing;
 *  - a campaign airs only inside its [startsAt, endsAt) window, in its allowed phases, on its placements;
 *  - scope must match the context; the MOST specific level present wins (category > race > federation >
 *    global), so a race's own sponsor replaces the global one there; inside a level, higher priority first;
 *  - creatives must suit the placement (surface TV / mobile, kinds) and pass the safety check;
 *  - campaigns of the winning level rotate by weight (advertiser rotation).
 */

const LEVEL: Record<CampaignScope["kind"], number> = { global: 0, federation: 1, race: 2, category: 3 };

const toMs = (t: string | number | undefined): number | null => {
  if (t == null || t === "") return null;
  const n = typeof t === "number" ? t : Date.parse(t);
  return Number.isFinite(n) ? n : null;
};

export function inWindow(c: Pick<Campaign, "startsAt" | "endsAt">, now: number): boolean {
  const start = toMs(c.startsAt);
  const end = toMs(c.endsAt);
  return (start == null || now >= start) && (end == null || now < end);
}

export function scopeMatches(scope: CampaignScope, ctx: AdContext): boolean {
  switch (scope.kind) {
    case "global":
      return true;
    case "federation":
      return !!ctx.federation && scope.federation.toLowerCase() === ctx.federation.toLowerCase();
    case "race":
      return !!ctx.raceUuid && scope.raceUuid === ctx.raceUuid;
    case "category":
      return !!ctx.raceUuid && !!ctx.categoryUuid && scope.raceUuid === ctx.raceUuid && scope.categoryUuid === ctx.categoryUuid;
  }
}

const phaseAllowed = (allowed: RacePhase[] | undefined, phase: RacePhase | null | undefined) => !allowed?.length || !phase || allowed.includes(phase);

/** Campaigns that may appear in this placement now, most specific level only, highest priority first. */
export function eligibleCampaigns(config: AdvertisingConfig, placement: PlacementId, ctx: AdContext): Campaign[] {
  if (!config.enabled || config.disabledPlacements.includes(placement)) return [];
  const ok = config.campaigns.filter(
    (c) => c.placements.includes(placement) && inWindow(c, ctx.now) && phaseAllowed(c.allowedPhases, ctx.phase) && scopeMatches(c.scope, ctx),
  );
  if (!ok.length) return [];
  const top = Math.max(...ok.map((c) => LEVEL[c.scope.kind]));
  return ok.filter((c) => LEVEL[c.scope.kind] === top).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
}

/** Safe creatives of one campaign that suit the placement. */
function campaignCreatives(c: Campaign, placement: PlacementId): SelectedCreative[] {
  const spec = PLACEMENTS[placement];
  const out: SelectedCreative[] = [];
  for (const raw of c.creatives) {
    if (raw.surface && raw.surface !== spec.surface) continue;
    if (!spec.kinds.includes(raw.kind)) continue;
    const safe = validateCreative(raw);
    if (safe) out.push({ ...safe, campaignId: c.id, advertiser: c.advertiser, ...(c.partnerType ? { partnerType: c.partnerType } : {}) });
  }
  return out;
}

/**
 * The rotation list of a placement: campaigns of the winning level interleaved by weight (a campaign of
 * weight 2 gets two turns per round), each turn taking that campaign's next creative.
 */
export function selectCreatives(config: AdvertisingConfig, placement: PlacementId, ctx: AdContext): SelectedCreative[] {
  const lists = eligibleCampaigns(config, placement, ctx)
    .map((c) => ({ weight: Math.max(1, Math.round(c.weight ?? 1)), items: campaignCreatives(c, placement), next: 0 }))
    .filter((l) => l.items.length > 0);
  if (!lists.length) return [];
  const total = lists.reduce((n, l) => n + l.items.length * l.weight, 0);
  const out: SelectedCreative[] = [];
  while (out.length < total) {
    for (const l of lists) for (let w = 0; w < l.weight && out.length < total; w++) out.push(l.items[l.next++ % l.items.length]);
  }
  return out;
}

/** How long a creative stays before the next one in a rotating slot. */
export const rotationDelay = (c: Pick<SelectedCreative, "durationMs">, config: Pick<AdvertisingConfig, "rotationMs">) => c.durationMs ?? config.rotationMs;

/** Fullscreen airings so far, per campaign (in memory; nothing is stored or sent). */
export type AiringLog = Map<string, number[]>;

export function frequencyAllows(c: Pick<Campaign, "id" | "minIntervalMs" | "maxPerHour">, log: AiringLog, now: number): boolean {
  const times = log.get(c.id) ?? [];
  const last = times.length ? times[times.length - 1] : null;
  if (c.minIntervalMs && last != null && now - last < c.minIntervalMs) return false;
  if (c.maxPerHour && times.filter((t) => now - t < 3_600_000).length >= c.maxPerHour) return false;
  return true;
}

export function recordAiring(log: AiringLog, campaignId: string, now: number) {
  const times = (log.get(campaignId) ?? []).filter((t) => now - t < 3_600_000);
  times.push(now);
  log.set(campaignId, times);
}

/**
 * The next commercial for a break: the first creative of the fullscreen rotation whose campaign passes its
 * frequency limits, starting after the last one aired (so advertisers alternate). `skip` = creatives that
 * failed to load.
 */
export function pickInterludeCreative(
  config: AdvertisingConfig,
  ctx: AdContext,
  log: AiringLog,
  after: string | null,
  skip: ReadonlySet<string> = new Set(),
): SelectedCreative | null {
  const list = selectCreatives(config, "TV_FULLSCREEN", ctx);
  if (!list.length) return null;
  const campaigns = new Map(config.campaigns.map((c) => [c.id, c]));
  const start = after ? list.findIndex((c) => `${c.campaignId}:${c.id}` === after) + 1 : 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[(start + i) % list.length];
    const camp = campaigns.get(c.campaignId);
    if (!camp || skip.has(`${c.campaignId}:${c.id}`)) continue;
    if (frequencyAllows(camp, log, ctx.now)) return c;
  }
  return null;
}

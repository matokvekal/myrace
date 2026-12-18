import { describe, expect, it } from "vitest";
import { eligibleCampaigns, frequencyAllows, pickInterludeCreative, recordAiring, selectCreatives, type AiringLog } from "../select";
import { isSafeLink, isSafeMediaUrl, validateCreative } from "../safety";
import { ADVERTISING_DISABLED } from "../source";
import type { AdvertisingConfig, Campaign } from "../types";

const NOW = Date.parse("2026-12-01T10:00:00Z");
const ctx = { raceUuid: "R", categoryUuid: "C", federation: "ISR", phase: "between" as const, now: NOW };
const camp = (over: Partial<Campaign>): Campaign => ({
  id: "c",
  advertiser: "A",
  scope: { kind: "global" },
  placements: ["TV_SIDE", "MOBILE_TOP", "TV_FULLSCREEN", "TV_TICKER"],
  creatives: [{ id: "t", kind: "text", text: "Hello" }],
  ...over,
});
const cfg = (campaigns: Campaign[], over: Partial<AdvertisingConfig> = {}): AdvertisingConfig => ({ ...ADVERTISING_DISABLED, enabled: true, campaigns, ...over });

describe("campaign selection", () => {
  it("disabled by default: the central switch, a switched-off placement, or no campaign → nothing", () => {
    expect(selectCreatives(ADVERTISING_DISABLED, "TV_SIDE", ctx)).toEqual([]);
    expect(selectCreatives({ ...cfg([camp({})]), enabled: false }, "TV_SIDE", ctx)).toEqual([]);
    expect(selectCreatives(cfg([camp({})], { disabledPlacements: ["TV_SIDE"] }), "TV_SIDE", ctx)).toEqual([]);
    expect(selectCreatives(cfg([camp({})]), "TV_HEADER", ctx)).toEqual([]); // not one of its placements
  });

  it("start / expiry dates and allowed race phases", () => {
    expect(selectCreatives(cfg([camp({ startsAt: NOW + 1 })]), "TV_SIDE", ctx)).toEqual([]);
    expect(selectCreatives(cfg([camp({ endsAt: "2026-12-01T09:59:59Z" })]), "TV_SIDE", ctx)).toEqual([]);
    expect(selectCreatives(cfg([camp({ startsAt: NOW - 1, endsAt: NOW + 1 })]), "TV_SIDE", ctx)).toHaveLength(1);
    expect(selectCreatives(cfg([camp({ allowedPhases: ["running"] })]), "TV_SIDE", ctx)).toEqual([]);
    expect(selectCreatives(cfg([camp({ allowedPhases: ["between"] })]), "TV_SIDE", ctx)).toHaveLength(1);
  });

  it("most specific scope wins: category > race > federation > global; priority inside a level", () => {
    const g = camp({ id: "g" });
    const f = camp({ id: "f", scope: { kind: "federation", federation: "isr" } });
    const r1 = camp({ id: "r1", scope: { kind: "race", raceUuid: "R" }, priority: 1 });
    const r5 = camp({ id: "r5", scope: { kind: "race", raceUuid: "R" }, priority: 5 });
    const other = camp({ id: "x", scope: { kind: "race", raceUuid: "OTHER" } });
    const k = camp({ id: "k", scope: { kind: "category", raceUuid: "R", categoryUuid: "C" } });
    expect(eligibleCampaigns(cfg([g, f]), "TV_SIDE", ctx).map((c) => c.id)).toEqual(["f"]);
    expect(eligibleCampaigns(cfg([g, f, r1, r5, other]), "TV_SIDE", ctx).map((c) => c.id)).toEqual(["r5", "r1"]);
    expect(eligibleCampaigns(cfg([g, r1, k]), "TV_SIDE", ctx).map((c) => c.id)).toEqual(["k"]);
    expect(eligibleCampaigns(cfg([g, r1, k]), "TV_SIDE", { ...ctx, categoryUuid: null }).map((c) => c.id)).toEqual(["r1"]);
  });

  it("separate TV / mobile creatives and placement kinds; unsafe creatives dropped", () => {
    const c = camp({
      creatives: [
        { id: "tv", kind: "text", text: "TV only", surface: "tv" },
        { id: "mob", kind: "text", text: "Mobile only", surface: "mobile" },
        { id: "vid", kind: "video", src: "/a.mp4" },
        { id: "bad", kind: "image", src: "javascript:alert(1)" },
      ],
    });
    expect(selectCreatives(cfg([c]), "TV_SIDE", ctx).map((x) => x.id)).toEqual(["tv"]); // video not a TV_SIDE kind
    expect(selectCreatives(cfg([c]), "MOBILE_TOP", ctx).map((x) => x.id)).toEqual(["mob"]);
    expect(selectCreatives(cfg([c]), "TV_FULLSCREEN", ctx).map((x) => x.id)).toEqual(["tv", "vid"]);
  });

  it("advertisers rotate by weight", () => {
    const a = camp({ id: "a", weight: 2, creatives: [{ id: "a1", kind: "text", text: "A" }] });
    const b = camp({ id: "b", creatives: [{ id: "b1", kind: "text", text: "B" }] });
    expect(selectCreatives(cfg([a, b]), "TV_SIDE", ctx).map((x) => x.campaignId)).toEqual(["a", "a", "b"]);
  });
});

describe("frequency and commercial-break picking", () => {
  it("display frequency (min interval) and frequency limit (per hour)", () => {
    const log: AiringLog = new Map();
    const c = { id: "c", minIntervalMs: 60_000, maxPerHour: 2 };
    expect(frequencyAllows(c, log, NOW)).toBe(true);
    recordAiring(log, "c", NOW);
    expect(frequencyAllows(c, log, NOW + 30_000)).toBe(false);
    expect(frequencyAllows(c, log, NOW + 61_000)).toBe(true);
    recordAiring(log, "c", NOW + 61_000);
    expect(frequencyAllows(c, log, NOW + 200_000)).toBe(false); // 2 this hour
    expect(frequencyAllows(c, log, NOW + 3_600_001)).toBe(true);
  });

  it("alternates advertisers, skips failed media and campaigns over their limit", () => {
    const a = camp({ id: "a", creatives: [{ id: "x", kind: "text", text: "A" }] });
    const b = camp({ id: "b", creatives: [{ id: "y", kind: "text", text: "B" }], maxPerHour: 1 });
    const config = cfg([a, b]);
    const log: AiringLog = new Map();
    expect(pickInterludeCreative(config, ctx, log, null)?.campaignId).toBe("a");
    expect(pickInterludeCreative(config, ctx, log, "a:x")?.campaignId).toBe("b");
    recordAiring(log, "b", NOW);
    expect(pickInterludeCreative(config, ctx, log, "a:x")?.campaignId).toBe("a"); // b used its hour
    expect(pickInterludeCreative(config, ctx, log, null, new Set(["a:x"]))).toBeNull(); // a failed, b limited
  });
});

describe("content safety", () => {
  it("media: https or same-site; data:image only for images; never javascript: / protocol-relative", () => {
    expect(isSafeMediaUrl("https://cdn.example/a.png", "image")).toBe(true);
    expect(isSafeMediaUrl("/logo.png", "logo")).toBe(true);
    expect(isSafeMediaUrl("http://x/a.png", "image")).toBe(false);
    expect(isSafeMediaUrl("//evil/a.png", "image")).toBe(false);
    expect(isSafeMediaUrl("javascript:alert(1)", "image")).toBe(false);
    expect(isSafeMediaUrl("data:image/png;base64,AAAA", "image")).toBe(true);
    expect(isSafeMediaUrl("data:image/svg+xml;base64,AAAA", "image")).toBe(false);
    expect(isSafeMediaUrl("data:image/png;base64,AAAA", "video")).toBe(false);
  });
  it("links: https or same-site only; unsafe links are removed, text is cleaned", () => {
    expect(isSafeLink("https://sponsor.example")).toBe(true);
    expect(isSafeLink("javascript:alert(1)")).toBe(false);
    const c = validateCreative({ id: "t", kind: "text", text: "Hi\u0000 <b>x</b>", href: "javascript:x" })!;
    expect(c.href).toBeUndefined();
    expect(c.text).toBe("Hi  <b>x</b>"); // rendered as text by React, never as HTML
    expect(validateCreative({ id: "i", kind: "image" })).toBeNull();
  });
});

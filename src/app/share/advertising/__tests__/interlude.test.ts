import { describe, expect, it } from "vitest";
import { initialInterlude, stepInterlude, type InterludeState } from "../interlude";
import { DEFAULT_INTERLUDE } from "../source";
import type { InterludeConfig, SelectedCreative } from "../types";

const ad: SelectedCreative = { id: "x", kind: "text", text: "Sponsor", campaignId: "a", advertiser: "A" };
const cfg: InterludeConfig = { ...DEFAULT_INTERLUDE, intervalMs: 100_000, adDurationMs: 10_000, maxDurationMs: 20_000 };
const pre = cfg.preBumper!.durationMs;
const post = cfg.postBumper!.durationMs;
const tick = (s: InterludeState, now: number, over: Partial<{ allowed: boolean; critical: boolean; ready: boolean; candidate: SelectedCreative | null }> = {}) =>
  stepInterlude(s, { type: "tick", now, allowed: true, critical: false, ready: true, candidate: ad, ...over }, cfg);

describe("commercial break sequence", () => {
  it("BROADCAST → pre-ad bumper → AD → post-ad bumper → BROADCAST, after the configured interval", () => {
    let s = initialInterlude(0);
    s = tick(s, 99_999);
    expect(s.stage).toBe("broadcast");
    s = tick(s, 100_000);
    expect(s.stage).toBe("preBumper");
    s = tick(s, 100_000 + pre);
    expect(s.stage).toBe("ad");
    expect(s.creative?.campaignId).toBe("a");
    s = tick(s, 100_000 + pre + 9_999);
    expect(s.stage).toBe("ad");
    s = tick(s, 100_000 + pre + 10_000);
    expect(s.stage).toBe("postBumper");
    const end = 100_000 + pre + 10_000 + post;
    s = tick(s, end);
    expect(s).toMatchObject({ stage: "broadcast", lastBreakEndedAt: end, lastYield: null, lastAired: "a:x" });
    expect(tick(s, end + 99_999).stage).toBe("broadcast"); // next break only after a full interval
  });

  it("never starts without an allowed phase, a candidate, or preloaded media", () => {
    const s = initialInterlude(0);
    expect(tick(s, 200_000, { allowed: false }).stage).toBe("broadcast");
    expect(tick(s, 200_000, { candidate: null }).stage).toBe("broadcast");
    expect(tick(s, 200_000, { ready: false }).stage).toBe("broadcast");
    expect(stepInterlude(s, { type: "tick", now: 200_000, allowed: true, critical: false, candidate: ad, ready: true }, { ...cfg, enabled: false }).stage).toBe("broadcast");
  });

  it("no bumpers configured: straight to the ad and straight back", () => {
    const bare = { ...cfg, preBumper: null, postBumper: null };
    let s = stepInterlude(initialInterlude(0), { type: "tick", now: 100_000, allowed: true, critical: false, candidate: ad, ready: true }, bare);
    expect(s.stage).toBe("ad");
    s = stepInterlude(s, { type: "tick", now: 110_000, allowed: true, critical: false, candidate: ad, ready: true }, bare);
    expect(s.stage).toBe("broadcast");
  });
});

describe("race information has priority", () => {
  const inAd = () => tick(tick(initialInterlude(0), 100_000), 100_000 + pre);

  it("a wave starting (phase no longer allowed) ends the break at once, skipping the post-ad bumper", () => {
    const s = tick(inAd(), 100_000 + pre + 1, { allowed: false });
    expect(s).toMatchObject({ stage: "broadcast", lastYield: "phase" });
  });
  it("a critical race event yields; so does the pre-ad bumper", () => {
    expect(tick(inAd(), 100_000 + pre + 1, { critical: true })).toMatchObject({ stage: "broadcast", lastYield: "critical" });
    expect(tick(tick(initialInterlude(0), 100_000), 100_001, { allowed: false }).stage).toBe("broadcast");
  });
  it("a break longer than maxDurationMs is cut", () => {
    const long = { ...ad, durationMs: 60_000 };
    let s = tick(tick(initialInterlude(0), 100_000, { candidate: long }), 100_000 + pre, { candidate: long });
    s = tick(s, 100_000 + cfg.maxDurationMs, { candidate: long });
    expect(s).toMatchObject({ stage: "broadcast", lastYield: "maxDuration" });
  });
  it("failed media returns to the race without the post-ad bumper; a failed bumper is skipped", () => {
    expect(stepInterlude(inAd(), { type: "mediaFailed", now: 100_000 + pre + 5 }, cfg)).toMatchObject({ stage: "broadcast", lastYield: "mediaFailed" });
    const inPre = tick(initialInterlude(0), 100_000);
    expect(stepInterlude(inPre, { type: "bumperFailed", now: 100_001 }, cfg).stage).toBe("ad");
  });
});

import { bumperOn } from "../branding/bumpers";
import type { InterludeConfig, SelectedCreative } from "./types";

/**
 * Commercial-break state machine (pure; the hook only feeds it the clock and the race state):
 *
 *   broadcast ──(interval elapsed, phase allowed, ad preloaded)──▶ preBumper ─▶ ad ─▶ postBumper ─▶ broadcast
 *
 * Race information always wins. From ANY break stage it returns to the broadcast at once — skipping the
 * post-ad bumper — when: the phase is no longer allowed (a wave started), a critical race event is signalled
 * (running waves changed), the break exceeded maxDurationMs, or the media failed. The broadcast scenes keep
 * running underneath with live data the whole time, so "returning" just removes the overlay.
 */
export type BreakStage = "broadcast" | "preBumper" | "ad" | "postBumper";
export type YieldReason = "phase" | "critical" | "maxDuration" | "mediaFailed";

export interface InterludeState {
  stage: BreakStage;
  stageStartedAt: number;
  breakStartedAt: number | null;
  creative: SelectedCreative | null;
  /** The interval to the next break counts from here. */
  lastBreakEndedAt: number;
  /** `${campaignId}:${creativeId}` of the last ad aired (advertisers alternate). */
  lastAired: string | null;
  /** Why the last break ended early, if it did. */
  lastYield: YieldReason | null;
}

export type InterludeEvent =
  | { type: "tick"; now: number; allowed: boolean; critical: boolean; candidate: SelectedCreative | null; ready: boolean }
  | { type: "mediaFailed"; now: number }
  | { type: "bumperFailed"; now: number };

export const creativeKey = (c: Pick<SelectedCreative, "campaignId" | "id">) => `${c.campaignId}:${c.id}`;

export const initialInterlude = (now: number): InterludeState => ({
  stage: "broadcast",
  stageStartedAt: now,
  breakStartedAt: null,
  creative: null,
  lastBreakEndedAt: now,
  lastAired: null,
  lastYield: null,
});

const backToRace = (s: InterludeState, now: number, reason: YieldReason | null): InterludeState => ({
  ...s,
  stage: "broadcast",
  stageStartedAt: now,
  breakStartedAt: null,
  creative: null,
  lastBreakEndedAt: now,
  lastYield: reason,
});

const enter = (s: InterludeState, stage: BreakStage, now: number): InterludeState => ({ ...s, stage, stageStartedAt: now });

export function stepInterlude(s: InterludeState, e: InterludeEvent, cfg: InterludeConfig): InterludeState {
  if (e.type === "mediaFailed") return s.stage === "ad" || s.stage === "preBumper" ? backToRace(s, e.now, "mediaFailed") : s;
  if (e.type === "bumperFailed") {
    if (s.stage === "preBumper") return enter(s, "ad", e.now);
    if (s.stage === "postBumper") return backToRace(s, e.now, null);
    return s;
  }

  const { now } = e;
  if (s.stage !== "broadcast") {
    if (!e.allowed) return backToRace(s, now, "phase");
    if (e.critical) return backToRace(s, now, "critical");
    if (s.breakStartedAt != null && now - s.breakStartedAt >= cfg.maxDurationMs) return backToRace(s, now, "maxDuration");
  }
  const elapsed = now - s.stageStartedAt;
  switch (s.stage) {
    case "broadcast": {
      if (!cfg.enabled || !e.allowed || e.critical || !e.candidate || !e.ready) return s;
      if (now - s.lastBreakEndedAt < cfg.intervalMs) return s;
      return {
        ...s,
        stage: bumperOn(cfg.preBumper) ? "preBumper" : "ad",
        stageStartedAt: now,
        breakStartedAt: now,
        creative: e.candidate,
        lastAired: creativeKey(e.candidate),
        lastYield: null,
      };
    }
    case "preBumper":
      return elapsed >= (cfg.preBumper?.durationMs ?? 0) ? enter(s, "ad", now) : s;
    case "ad": {
      const airtime = s.creative?.durationMs ?? cfg.adDurationMs;
      if (elapsed < airtime) return s;
      return bumperOn(cfg.postBumper) ? enter(s, "postBumper", now) : backToRace(s, now, null);
    }
    case "postBumper":
      return elapsed >= (cfg.postBumper?.durationMs ?? 0) ? backToRace(s, now, null) : s;
  }
}

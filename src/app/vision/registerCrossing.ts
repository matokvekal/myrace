/**
 * A camera is another judge: a validated crossing becomes the SAME registration a judge's tap makes (`recordLap`), so the race engine's
 * rules apply unchanged (minimum lap time, duplicate protection, finished riders, permissions, categories, laps). This file only
 * decides WHICH rider a number belongs to; it never counts a lap, never invents a number and never changes a crossing time.
 *
 *   0 riders with this number          -> unknown     (kept as an observation, nothing registered)
 *   listed but not racing now          -> notRacing   (not started yet, finished, DNF/DSQ/DNS)
 *   several racing riders, same number -> ambiguous   (flagged, never guessed: overlapping waves with equal numbers)
 */
import type { RiderProps } from "@/types/types";
import type { LapOutcome } from "../race/[id]/heat/[heatId]/useLapRecording";
import type { CrossingMessage, Outcome } from "../../../plugins/vision/embed/protocol";

export interface Deps {
  raceUuid: string;
  riders: () => RiderProps[];
  /** Started and still on the road: category running, not finished, not DNF/DSQ/DNS. */
  isRacing: (r: RiderProps) => boolean;
  /** The race's registration mode allows cameras to register (HYBRID, CAMERA_ONLY). */
  mayRegister: () => boolean;
  /** The shared registration mechanism (the heat page's recordLap with source "camera"). */
  register: (rider: RiderProps, at: Date) => LapOutcome;
}

export function resolveBib(riders: RiderProps[], raceUuid: string, bib: string, isRacing: (r: RiderProps) => boolean): { kind: "rider"; rider: RiderProps } | { kind: "unknown" | "notRacing" | "ambiguous" } {
  const same = riders.filter((r) => r.raceUuid === raceUuid && String(r.bibNumber) === bib);
  if (!same.length) return { kind: "unknown" };
  const racing = same.filter(isRacing);
  if (!racing.length) return { kind: "notRacing" };
  if (racing.length > 1) return { kind: "ambiguous" };
  return { kind: "rider", rider: racing[0]! };
}

export function outcomeOf(o: LapOutcome): Outcome {
  if (o.ok) return "registered";
  if (o.reason === "tooSoon" || o.reason === "doubleTap") return "duplicate"; // the passage was already registered (by a judge or another camera)
  if (o.reason === "finished" || o.reason === "ignoredWave") return "notRacing";
  return "refused";
}

/** One crossing, at most once per id (a retry or a repeated message never registers twice). */
export function createRegistrar(d: Deps): (c: CrossingMessage) => Outcome {
  const seen = new Set<string>();
  return (c) => {
    if (seen.has(c.id)) return "duplicate";
    seen.add(c.id);
    if (seen.size > 5000) seen.delete(seen.values().next().value!);
    if (!d.mayRegister()) return "observeOnly";
    const r = resolveBib(d.riders(), d.raceUuid, c.bib, d.isRacing);
    if (r.kind !== "rider") return r.kind;
    return outcomeOf(d.register(r.rider, new Date(c.atMs)));
  };
}

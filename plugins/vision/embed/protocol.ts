/**
 * Messages between the COMMISSAIRE app (host) and the camera page it embeds in the CAMERA modal. Same origin only; the host checks the
 * sender window and origin on every message. The camera page never touches a race: it reports what it saw, the host decides what counts.
 */
import type { CrossingMessage } from "../harness/embedHooks";
export type { CrossingMessage };

/** What the host did with a crossing. Shown on the camera page only as counters. */
export type Outcome = "registered" | "duplicate" | "unknown" | "ambiguous" | "notRacing" | "observeOnly" | "refused";

/** Where the race is, as the app sees it. The camera follows it by itself; it never asks the judge to start or stop anything. */
export type RaceState = "before" | "active" | "finished";
export const RACE_STATES: readonly RaceState[] = ["before", "active", "finished"];

export type ToCamera =
  | { type: "vision:init"; raceUuid: string; bibs: string[]; link: { baseUrl: string; token: string } | null; mode: string | null; usedNames: string[] }
  | { type: "vision:riders"; bibs: string[] }
  | { type: "vision:token"; token: string }
  | { type: "vision:mode"; mode: string | null }
  | { type: "vision:raceState"; state: RaceState }
  | { type: "vision:result"; id: string; outcome: Outcome; bib: string };

export type FromCamera =
  | { type: "vision:ready" }
  | { type: "vision:crossing"; crossing: CrossingMessage }
  | { type: "vision:needToken" }
  | { type: "vision:close" };

const typeOf = (d: unknown): string | null => (d && typeof d === "object" && typeof (d as { type?: unknown }).type === "string" ? (d as { type: string }).type : null);
const TO = ["vision:init", "vision:riders", "vision:token", "vision:mode", "vision:raceState", "vision:result"];
const FROM = ["vision:ready", "vision:crossing", "vision:needToken", "vision:close"];
export const isToCamera = (d: unknown): d is ToCamera => TO.includes(typeOf(d) ?? "");
export const isFromCamera = (d: unknown): d is FromCamera => FROM.includes(typeOf(d) ?? "");

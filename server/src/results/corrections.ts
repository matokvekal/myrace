/**
 * Direct corrections of an OFFICIAL result (feature 3): what an amendment may change after an appeal.
 * Pure (no database): the route calls it per correction, inside the amendment's transaction.
 *
 *  - Only the kinds a results judge may already make: lap count, status, UCI removal.
 *  - Each one is checked like a live action: payload shape, the member's rights (role and scope), and the
 *    shared rules engine (a refused one rejects the whole amendment).
 *  - The new result is what the engine derives; nothing is written here.
 */
import { randomUUID } from "node:crypto";
import { authorizeAction, type EffectiveAccess } from "../../../src/shared/race/access.js";
import { PROTOCOL_VERSION, type RaceAction } from "../../../src/shared/race/actions.js";
import { actionTime, applyAction, type Changes } from "../../../src/shared/race/engine.js";
import type { RaceState } from "../../../src/shared/race/state.js";
import { payloadError } from "../races/schemas.js";

export const CORRECTION_TYPES = ["LapCountCorrection", "StatusCorrection", "RiderRemoved"] as const;
export type CorrectionType = (typeof CORRECTION_TYPES)[number];
export interface CorrectionInput {
  type: CorrectionType;
  payload: Record<string, unknown>;
}

export type CorrectionOutcome =
  | { ok: true; action: RaceAction; changes: Changes }
  | { ok: false; status: 400 | 403 | 409; code: "invalid" | "forbidden" | "out_of_scope" | "correction_refused"; message: string };

/** Checks one correction against the state and, when allowed, APPLIES it to `state` (in place). */
export function applyCorrection(state: RaceState, access: EffectiveAccess, input: CorrectionInput, raceUuid: string, nowIso = new Date().toISOString()): CorrectionOutcome {
  const bad = payloadError(input.type, input.payload);
  if (bad) return { ok: false, status: 400, code: "invalid", message: `Correction refused: ${bad}` };
  const action = { actionId: randomUUID(), raceUuid, type: input.type, payload: input.payload, deviceTime: nowIso, clockOffsetMs: 0, deviceId: "server-amend", protocolVersion: PROTOCOL_VERSION } as RaceAction;
  const auth = authorizeAction(access, action, state);
  if (!auth.ok) {
    if (auth.reason === "invalid") return { ok: false, status: 409, code: "correction_refused", message: "The rider was not found in this race" };
    return { ok: false, status: 403, code: auth.reason === "forbidden" ? "forbidden" : "out_of_scope", message: "You may not make this correction" };
  }
  const r = applyAction(state, action, actionTime(action));
  if (!r.applied) return { ok: false, status: 409, code: "correction_refused", message: `The correction was refused (${r.reason})` };
  return { ok: true, action, changes: r.changes };
}

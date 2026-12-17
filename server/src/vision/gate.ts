/**
 * VISION access: who may use the camera module. Server-side, on every route.
 *   1. the global master switch (env VISION_ENABLED) must be on;
 *   2. the race's customer (races."accountId") must have the `vision.enabled` entitlement (default OFF);
 *   3. cameras that are live at the same time are limited by `vision.maxCameras`.
 * A disabled customer gets 404, as if the module did not exist (nothing to discover or probe).
 */
import type { Db } from "../db/pool.js";
import { ApiError } from "../lib/core.js";
import { resolveEntitlements } from "../admin/entitlements.js";

export interface VisionAllowance { enabled: boolean; maxCameras: number }
export const NO_VISION: VisionAllowance = { enabled: false, maxCameras: 0 };

/** Pure: what the resolved entitlement values allow. */
export function allowanceFrom(effective: Record<string, unknown>): VisionAllowance {
  if (effective["vision.enabled"] !== true) return NO_VISION;
  const n = effective["vision.maxCameras"];
  return { enabled: true, maxCameras: typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0 };
}

/** The allowance of the customer that owns this race. An unknown race, or one with no customer, gets none. */
export async function visionForRace(d: Db, raceUuid: string): Promise<VisionAllowance> {
  const race = await d.one<{ accountId: string | null }>(`SELECT "accountId" FROM races WHERE uuid = $1 AND "deletedAt" IS NULL`, [raceUuid]);
  if (!race?.accountId) return NO_VISION;
  return allowanceFrom((await resolveEntitlements(d, race.accountId)).effective);
}

export async function requireVision(d: Db, raceUuid: string): Promise<VisionAllowance> {
  const a = await visionForRace(d, raceUuid);
  if (!a.enabled) throw new ApiError(404, "not_found", "Not found");
  return a;
}

/** Pure: may one more camera go live? `live` = cameras of this race already counted as live (not this one). */
export const cameraSlotAvailable = (live: number, max: number): boolean => max > 0 && live < max;

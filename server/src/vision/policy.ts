/**
 * VISION registration policy: which SOURCES of a lap the race accepts right now. Enforced on the server for every AddLap, so a
 * modified client cannot bypass it. Nothing here counts laps or decides who crossed first: the race engine and its
 * "first valid registration wins" rule (isDuplicateLap) do that for every source alike.
 *
 *   COMMISSAIRE_ONLY  judges register, cameras only observe (their laps are refused, their observations kept)
 *   HYBRID            judges AND cameras register; the first valid registration of a passage wins, the rest are duplicates
 *   CAMERA_ONLY       cameras register; a judge's tapped lap is refused (a recovered passage or a correction is still accepted)
 *
 * VISION off for the race (master switch, customer entitlement) or a camera that is not a platform administrator: cameras never
 * register, judges always do, exactly as if the module did not exist.
 */
import type { Db } from "../db/pool.js";
import { env } from "../config/env.js";
import { isPlatformAdmin } from "../admin/platformAdmin.js";
import { DEFAULT_VISION_MODE, isVisionMode, type VisionMode } from "../../../src/shared/vision/modes.js";
import { visionForRace } from "./gate.js";

export interface RegistrationPolicy { camera: boolean; manual: boolean; mode: VisionMode | null }
export const NORMAL_RACE: RegistrationPolicy = { camera: false, manual: true, mode: null };

export const policyFor = (mode: VisionMode): RegistrationPolicy => ({
  mode,
  camera: mode !== "COMMISSAIRE_ONLY",
  manual: mode !== "CAMERA_ONLY",
});

export async function raceMode(d: Db, raceUuid: string): Promise<VisionMode> {
  const r = await d.one<{ mode: string }>(`SELECT mode FROM vision_race_settings WHERE "raceUuid" = $1`, [raceUuid]);
  return isVisionMode(r?.mode) ? r!.mode : DEFAULT_VISION_MODE;
}

export async function registrationPolicy(d: Db, raceUuid: string): Promise<RegistrationPolicy> {
  if (!env.VISION_ENABLED) return NORMAL_RACE; // the normal path costs no query at all
  if (!(await visionForRace(d, raceUuid)).enabled) return NORMAL_RACE;
  return policyFor(await raceMode(d, raceUuid));
}

/** The reason when this AddLap is refused by the policy, or null. `forbidden` is an existing reason (no schema change). */
export async function lapRefusedByPolicy(d: Db, policy: RegistrationPolicy, userId: string, payload: { source?: "camera"; recovered?: true }): Promise<"forbidden" | null> {
  if (payload.source === "camera") return !payload.recovered && policy.camera && (await isPlatformAdmin(d, userId)) ? null : "forbidden";
  if (payload.recovered) return null;
  return policy.manual ? null : "forbidden";
}

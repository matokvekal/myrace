/**
 * Camera registry and heartbeat. A camera is identified by the id its phone made once; the licence limit
 * (`vision.maxCameras`) counts cameras of THIS race that reported within the amber window, never the camera itself.
 */
import { z } from "zod";
import { tx, type Db } from "../db/pool.js";
import { ApiError } from "../lib/core.js";
import { CAMERA_ROLES, countsAsLive, healthOf, isModelId, type Health } from "../../../src/shared/vision/models.js";
import { cameraSlotAvailable } from "./gate.js";

export const heartbeatBody = z.object({
  cameraId: z.string().uuid(),
  name: z.string().trim().min(1).max(60),
  role: z.enum(CAMERA_ROLES),
  position: z.string().trim().max(80).default(""),
  evidenceCamera: z.boolean().default(false),
  models: z.array(z.string().refine(isModelId)).max(4).default([]),
  health: z.object({
    fps: z.number().min(0).max(240).optional(),
    inferMs: z.number().min(0).max(60_000).optional(),
    pendingFrames: z.number().int().min(0).max(100_000).optional(),
    skippedFrames: z.number().int().min(0).optional(),
    battery: z.number().min(0).max(1).optional(),
    charging: z.boolean().optional(),
    storageFreeMb: z.number().min(0).optional(),
    evidenceCount: z.number().int().min(0).optional(),
    offlineQueue: z.number().int().min(0).optional(),
  }).default({}),
});
export type HeartbeatBody = z.infer<typeof heartbeatBody>;

export interface CameraView { cameraId: string; name: string; role: string; position: string; evidenceCamera: boolean; models: string[]; health: Record<string, unknown>; lastSeenAt: string; ageMs: number; status: Health }

export async function listCameras(d: Db, raceUuid: string): Promise<CameraView[]> {
  const rows = await d.query<{ cameraId: string; name: string; role: string; position: string; evidenceCamera: boolean; models: string[]; health: Record<string, unknown>; lastSeenAt: Date; ageMs: number }>(
    `SELECT "cameraId", name, role, position, "evidenceCamera", models, health, "lastSeenAt", (EXTRACT(EPOCH FROM (now() - "lastSeenAt")) * 1000)::bigint::int AS "ageMs"
     FROM vision_cameras WHERE "raceUuid" = $1 ORDER BY "firstSeenAt", name`, [raceUuid]);
  return rows.map((r) => ({ ...r, lastSeenAt: new Date(r.lastSeenAt).toISOString(), status: healthOf(r.ageMs) }));
}

/** Records a heartbeat, or refuses with 409 when this would be one camera too many for the licence. Serialised per race. */
export async function heartbeat(d: Db, raceUuid: string, userId: string, maxCameras: number, b: HeartbeatBody): Promise<CameraView[]> {
  await tx(async (t) => {
    await t.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`vision:${raceUuid}`]); // two cameras starting together cannot both take the last slot
    const mine = await t.one<{ userId: string }>(`SELECT "userId" FROM vision_cameras WHERE "raceUuid" = $1 AND "cameraId" = $2`, [raceUuid, b.cameraId]);
    if (mine && mine.userId !== userId) throw new ApiError(409, "camera_taken", "This camera id belongs to another user");
    const others = await t.query<{ cameraId: string; ageMs: number }>(
      `SELECT "cameraId", (EXTRACT(EPOCH FROM (now() - "lastSeenAt")) * 1000)::bigint::int AS "ageMs" FROM vision_cameras WHERE "raceUuid" = $1 AND "cameraId" <> $2`, [raceUuid, b.cameraId]);
    if (!cameraSlotAvailable(others.filter((o) => countsAsLive(o.ageMs)).length, maxCameras)) throw new ApiError(409, "camera_limit", `This licence allows ${maxCameras} camera(s) at the same time`);
    // One evidence camera per race, and it is a FRONT camera. The first live holder keeps it (two cameras asking never take it from
    // each other on every heartbeat); when the holder has been silent it passes to the next front camera that asks.
    const holder = await t.query<{ cameraId: string; ageMs: number }>(
      `SELECT "cameraId", (EXTRACT(EPOCH FROM (now() - "lastSeenAt")) * 1000)::bigint::int AS "ageMs" FROM vision_cameras WHERE "raceUuid" = $1 AND "evidenceCamera" AND "cameraId" <> $2`, [raceUuid, b.cameraId]);
    const taken = holder.some((h) => countsAsLive(h.ageMs));
    const evidence = b.evidenceCamera && b.role === "front" && !taken;
    if (evidence) await t.query(`UPDATE vision_cameras SET "evidenceCamera" = false WHERE "raceUuid" = $1 AND "cameraId" <> $2`, [raceUuid, b.cameraId]);
    await t.query(
      `INSERT INTO vision_cameras ("raceUuid", "cameraId", "userId", name, role, position, "evidenceCamera", models, health)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
       ON CONFLICT ("raceUuid", "cameraId") DO UPDATE
         SET name = EXCLUDED.name, role = EXCLUDED.role, position = EXCLUDED.position, "evidenceCamera" = EXCLUDED."evidenceCamera",
             models = EXCLUDED.models, health = EXCLUDED.health, "lastSeenAt" = now()`,
      [raceUuid, b.cameraId, userId, b.name, b.role, b.position, evidence, b.models, JSON.stringify(b.health)],
    );
  });
  return listCameras(d, raceUuid);
}

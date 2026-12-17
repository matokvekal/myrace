/**
 * Shadow observations. Stored apart from the race: this module never touches races, riders, categories, race_events or the
 * sync queue, so nothing a camera sees can change an official result. The capture time is the camera's; the server's
 * receive time is kept separately and is never used for order or timing.
 */
import { z } from "zod";
import type { Db } from "../db/pool.js";
import { isModelId } from "../../../src/shared/vision/models.js";

const read = z.object({
  model: z.string().refine(isModelId),
  strategy: z.string().max(24).optional(), // as the camera names it (frame strategy; F and G experiments included)
  bib: z.string().max(12).nullable(),
  confidence: z.number().min(0).max(1),
  reads: z.number().int().min(0).max(10_000),
});
export const observationBody = z.object({
  id: z.string().uuid(),
  cameraId: z.string().uuid(),
  trackId: z.number().int().min(0),
  capturedAt: z.number().int().positive(), // ms since epoch on the camera's clock, corrected by the client
  uncertaintyMs: z.number().int().min(0).max(60_000),
  estimated: z.boolean().default(false),
  wave: z.number().int().min(0).max(1000).nullable().default(null),
  reads: z.array(read).max(6).default([]),
  confidence: z.object({ bib: z.string().max(10), crossing: z.string().max(10), position: z.string().max(10) }).nullable().default(null),
  hasEvidence: z.boolean().default(false),
});
export const observationsBody = z.object({ observations: z.array(observationBody).min(1).max(200) });
export type ObservationBody = z.infer<typeof observationBody>;

/** Idempotent by id: a retry adds nothing, a later read set (number, model B) replaces the earlier one, the capture time is never rewritten. Returns how many were new. */
export async function saveObservations(d: Db, raceUuid: string, list: ObservationBody[]): Promise<number> {
  let added = 0;
  for (const o of list) {
    const r = await d.query<{ id: string; inserted: boolean }>(
      `INSERT INTO vision_observations (id, "raceUuid", "cameraId", "trackId", "capturedAt", "uncertaintyMs", estimated, wave, reads, confidence, "hasEvidence")
       VALUES ($1, $2, $3, $4, to_timestamp($5 / 1000.0), $6, $7, $8, $9::jsonb, $10::jsonb, $11)
       ON CONFLICT (id) DO UPDATE SET reads = EXCLUDED.reads, confidence = EXCLUDED.confidence, "hasEvidence" = EXCLUDED."hasEvidence"
         WHERE vision_observations."raceUuid" = EXCLUDED."raceUuid" AND vision_observations."cameraId" = EXCLUDED."cameraId"
       RETURNING id, (xmax = 0) AS inserted`,
      [o.id, raceUuid, o.cameraId, o.trackId, o.capturedAt, o.uncertaintyMs, o.estimated, o.wave, JSON.stringify(o.reads), o.confidence ? JSON.stringify(o.confidence) : null, o.hasEvidence],
    );
    added += r.filter((x) => x.inserted).length; // a later, fuller read of a crossing updates it; its capture time never changes
  }
  return added;
}

export async function listObservations(d: Db, raceUuid: string, limit = 2000) {
  return d.query(
    `SELECT id, "cameraId", "trackId", (EXTRACT(EPOCH FROM "capturedAt") * 1000)::bigint::float8 AS "capturedAt", "uncertaintyMs", estimated, wave, reads, confidence, "hasEvidence", "receivedAt"
     FROM vision_observations WHERE "raceUuid" = $1 ORDER BY "capturedAt" DESC, id LIMIT $2`, [raceUuid, Math.min(Math.max(1, limit), 5000)]).then((rows) => rows.reverse());
}

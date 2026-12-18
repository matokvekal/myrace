/**
 * VISION routes (beta). Every route goes through the normal race membership check FIRST (a non-member learns nothing), then
 * `requireVisionUser`: module on for the race's customer AND the caller is a verified platform administrator (private beta).
 * Shadow mode: nothing here writes race data; see observations.ts.
 */
import express, { Router } from "express";
import { z } from "zod";
import { db } from "../db/pool.js";
import { authed, requireAuth } from "../auth/auth.js";
import { ApiError, route } from "../lib/core.js";
import { logAudit } from "../accounts/accounts.js";
import { canManageRace } from "../../../src/shared/race/access.js";
import { requireMember } from "../races/access.js";
import { DEFAULT_VISION_MODE, isVisionMode, type VisionMode } from "../../../src/shared/vision/modes.js";
import { heartbeat, heartbeatBody, listCameras } from "./cameras.js";
import { evidenceBroker, MAX_IMAGE_BYTES } from "./evidence.js";
import { listObservations, observationsBody, saveObservations } from "./observations.js";
import { requireVisionUser, visionForUser } from "./gate.js";

export const visionRouter = Router({ mergeParams: true });
visionRouter.use(requireAuth);

const raceOf = (req: { params: Record<string, unknown> }) => String(req.params.raceUuid);
/** Member of the race AND allowed VISION. Returns the licence allowance. */
async function access(req: express.Request) {
  const raceUuid = raceOf(req), userId = authed(req).userId;
  const m = await requireMember(db, raceUuid, userId);
  const allowance = await requireVisionUser(db, raceUuid, userId);
  return { raceUuid, userId, m, allowance };
}
const modeOf = async (raceUuid: string): Promise<VisionMode> => {
  const r = await db.one<{ mode: string }>(`SELECT mode FROM vision_race_settings WHERE "raceUuid" = $1`, [raceUuid]);
  return isVisionMode(r?.mode) ? r!.mode : DEFAULT_VISION_MODE;
};

/** May this user use VISION in this race? Anyone else gets `enabled: false` (no detail). */
visionRouter.get("/", route(async (req, res) => {
  const raceUuid = raceOf(req), userId = authed(req).userId;
  await requireMember(db, raceUuid, userId);
  const a = await visionForUser(db, raceUuid, userId);
  res.json(a.enabled ? { enabled: true, maxCameras: a.maxCameras, mode: await modeOf(raceUuid) } : { enabled: false });
}));

/**
 * Beta: only COMMISSAIRE_ONLY (cameras observe, nothing registers). CAMERA_ONLY and HYBRID need the registration path, which
 * is built after the field trial; asking for them is refused rather than silently accepted.
 */
visionRouter.put("/mode", route(async (req, res) => {
  const { raceUuid, userId, m } = await access(req);
  if (!canManageRace({ ...m, trial: m.trialUntil !== null })) throw new ApiError(403, "forbidden", "Only the race owner or an admin can change the VISION mode");
  const { mode } = z.object({ mode: z.string() }).parse(req.body);
  if (!isVisionMode(mode)) throw new ApiError(400, "invalid", "Unknown mode");
  await db.query(
    `INSERT INTO vision_race_settings ("raceUuid", mode, "updatedBy") VALUES ($1, $2, $3)
     ON CONFLICT ("raceUuid") DO UPDATE SET mode = EXCLUDED.mode, "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = now()`, [raceUuid, mode, userId]);
  await logAudit(db, { raceUuid, actorUserId: userId, action: "vision.modeSet", entityType: "race", entityId: raceUuid, data: { mode } });
  res.json({ mode });
}));

visionRouter.get("/cameras", route(async (req, res) => {
  const { raceUuid, allowance } = await access(req);
  res.json({ maxCameras: allowance.maxCameras, cameras: await listCameras(db, raceUuid) });
}));
visionRouter.post("/cameras/heartbeat", route(async (req, res) => {
  const { raceUuid, userId, allowance } = await access(req);
  const cameras = await heartbeat(db, raceUuid, userId, allowance.maxCameras, heartbeatBody.parse(req.body));
  res.json({ serverTime: Date.now(), evidenceCameraId: cameras.find((c) => c.evidenceCamera)?.cameraId ?? null, maxCameras: allowance.maxCameras, mode: await modeOf(raceUuid), cameras, evidenceRequests: evidenceBroker.pendingFor(raceUuid, String(req.body.cameraId)) });
}));

/**
 * The race's accepted laps (not undone) with who registered them: the reference of the comparison report. Read only.
 * `source` is "camera" for a lap a camera registered, "judge" for a tapped, spoken or typed one. Numbers and times only, no names.
 */
visionRouter.get("/reference", route(async (req, res) => {
  const { raceUuid } = await access(req);
  const rows = await db.query<{ bib: number | null; at: number; source: string }>(
    `SELECT r."bibNumber" AS bib, (extract(epoch FROM e."eventAt") * 1000)::bigint AS at,
            CASE WHEN e.payload->>'source' = 'camera' THEN 'camera' ELSE 'judge' END AS source
     FROM race_events e JOIN riders r ON r."raceUuid" = e."raceUuid" AND r.uuid::text = e.payload->>'riderUuid'
     WHERE e."raceUuid" = $1 AND e.type = 'AddLap' AND e.applied AND COALESCE(e.payload->>'recovered', 'false') <> 'true'
       AND NOT EXISTS (SELECT 1 FROM race_events u WHERE u."raceUuid" = e."raceUuid" AND u.type = 'Undo' AND u.applied AND u.payload->>'targetActionId' = e."actionId"::text)
     ORDER BY e."eventAt" LIMIT 20000`, [raceUuid]);
  res.json({ laps: rows.filter((r) => r.bib !== null).map((r) => ({ bib: String(r.bib), tMs: Number(r.at), source: r.source })) });
}));

visionRouter.post("/observations", route(async (req, res) => {
  const { raceUuid } = await access(req);
  const { observations } = observationsBody.parse(req.body);
  res.status(201).json({ added: await saveObservations(db, raceUuid, observations), received: observations.length });
}));
visionRouter.get("/observations", route(async (req, res) => {
  const { raceUuid } = await access(req);
  res.json({ observations: await listObservations(db, raceUuid, Number(req.query.limit) || 2000) });
}));

// ---- Evidence: temporary, in-memory, judge-only -------------------------------------------------------------------
visionRouter.post("/evidence/requests", route(async (req, res) => {
  const { raceUuid, userId } = await access(req);
  const { observationId } = z.object({ observationId: z.string().uuid() }).parse(req.body);
  const obs = await db.one<{ cameraId: string; hasEvidence: boolean }>(`SELECT "cameraId", "hasEvidence" FROM vision_observations WHERE id = $1 AND "raceUuid" = $2`, [observationId, raceUuid]);
  if (!obs) throw new ApiError(404, "not_found", "Not found");
  const cam = (await listCameras(db, raceUuid)).find((c) => c.cameraId === obs.cameraId);
  if (!obs.hasEvidence || !cam || !cam.evidenceCamera || cam.status === "red") { res.json({ state: "unavailable", message: "Evidence currently unavailable" }); return; }
  const r = evidenceBroker.request(raceUuid, observationId, obs.cameraId, userId);
  if ("error" in r) throw new ApiError(429, "busy", "Too many evidence requests are open; try again in a moment");
  res.status(202).json(r);
}));
visionRouter.get("/evidence/requests/:id", route(async (req, res) => {
  const { raceUuid } = await access(req);
  const s = evidenceBroker.status(raceUuid, String(req.params.id));
  if (s.state !== "ready") { res.json({ state: s.state === "expired" ? "unavailable" : s.state }); return; }
  // JSON with the picture inline: it goes through the same authenticated client as every other call, never cached, never stored.
  res.set("Cache-Control", "no-store").json({ state: "ready", contentType: s.contentType, image: s.image!.toString("base64") });
}));
/** The camera answers a request: the JPEG, or 204-style "unavailable" with ?unavailable=1. */
visionRouter.post("/evidence/requests/:id", express.raw({ type: ["image/jpeg", "application/octet-stream"], limit: MAX_IMAGE_BYTES }), route(async (req, res) => {
  const { raceUuid, userId } = await access(req);
  const cameraId = z.string().uuid().parse(req.query.cameraId);
  if (!(await db.one(`SELECT 1 FROM vision_cameras WHERE "raceUuid" = $1 AND "cameraId" = $2 AND "userId" = $3`, [raceUuid, cameraId, userId]))) throw new ApiError(404, "not_found", "Not found");
  const body = Buffer.isBuffer(req.body) && req.body.length ? (req.body as Buffer) : null;
  const ok = evidenceBroker.fulfil(raceUuid, cameraId, String(req.params.id), req.query.unavailable ? null : body);
  if (!ok) throw new ApiError(404, "not_found", "No such open request");
  res.json({ ok: true });
}));

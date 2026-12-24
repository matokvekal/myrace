/**
 * VISION COLLECT routes. Every route: signed in + the collector gate (gate.ts); race routes also require race membership first.
 * Nothing here writes race data; feed.ts is the only database read of the race.
 *
 *   /api/v1/races/:raceUuid/collect   feed, heartbeat, frames, observations, gaps  (the camera phones)
 *   /api/v1/collect                   access, datasets, export, delete              (private administration)
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import express, { Router, type Request } from "express";
import { z } from "zod";
import { logAudit } from "../accounts/accounts.js";
import { authed, requireAuth } from "../auth/auth.js";
import { env } from "../config/env.js";
import { db } from "../db/pool.js";
import { ApiError, logger, route } from "../lib/core.js";
import { requireMember } from "../races/access.js";
import { CAMERA_POSITIONS, MAX_FRAME_BYTES } from "../../../src/shared/collect/dataset.js";
import { crossings, feed, raceContext, raceState } from "./feed.js";
import { isCollector, requireCollector } from "./gate.js";
import { summary, writeExport } from "./export.js";
import * as store from "./storage.js";

const uuid = z.string().uuid();
const count = z.number().int().min(0).max(1e12);

// ---- camera phones ---------------------------------------------------------------------------------------------------

export const collectRaceRouter = Router({ mergeParams: true });
collectRaceRouter.use(requireAuth);

async function access(req: Request) {
  const raceUuid = String((req.params as Record<string, unknown>).raceUuid), userId = authed(req).userId;
  await requireMember(db, raceUuid, userId); // a non-member learns nothing about the race
  await requireCollector(db, userId);
  return { raceUuid: store.safeId(raceUuid), userId };
}

collectRaceRouter.get("/feed", route(async (req, res) => {
  const { raceUuid } = await access(req);
  res.json(await feed(db, raceUuid, z.coerce.number().int().min(0).parse(req.query.after ?? 0)));
}));

const heartbeatBody = z.object({
  cameraId: uuid,
  name: z.string().trim().min(1).max(60),
  position: z.enum(CAMERA_POSITIONS),
  stats: z.object({
    framesCaptured: count, framesExpected: count, localMb: count, freeMb: count.nullable(), pendingUploads: count, uploadedBytes: count, failed: count,
    crossings: count, battery: z.number().min(0).max(1).nullable(), clockRttMs: count, phase: z.string().max(20),
    intervalMs: count, maxWidth: count, quality: z.number().min(0).max(1), preMs: count, postMs: count, bufferSec: count,
  }).partial().default({}),
});

collectRaceRouter.post("/heartbeat", route(async (req, res) => {
  const { raceUuid, userId } = await access(req);
  const body = heartbeatBody.parse(req.body);
  const { name, date } = await raceState(db, raceUuid);
  store.heartbeat(raceUuid, { name, date }, userId, body);
  res.json({ serverTime: Date.now() });
}));

const frameQuery = z.object({
  cameraId: uuid,
  capturedAt: z.coerce.number().int().positive(),
  clockOffsetMs: z.coerce.number().int(),
  clockRttMs: z.coerce.number().int().min(0),
  seq: z.coerce.number().int().min(1),
  intervalMs: z.coerce.number().int().min(1).max(60_000),
  width: z.coerce.number().int().min(1).max(8000),
  height: z.coerce.number().int().min(1).max(8000),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

collectRaceRouter.put("/frames/:frameId", express.raw({ type: "image/jpeg", limit: MAX_FRAME_BYTES }), route(async (req, res) => {
  const { raceUuid, userId } = await access(req);
  const q = frameQuery.parse(req.query);
  if (q.capturedAt <= store.deletedAt(raceUuid)) throw new ApiError(410, "dataset_deleted", "This dataset was deleted");
  store.ownCamera(raceUuid, q.cameraId, userId);
  if (!Buffer.isBuffer(req.body)) throw new ApiError(400, "invalid", "Send the picture as image/jpeg");
  const { cameraId, ...meta } = q;
  const saved = await store.saveFrame(raceUuid, cameraId, { frameId: store.safeId(req.params.frameId), ...meta }, req.body as Buffer);
  res.json({ sha256: saved.sha256, bytes: saved.bytes });
}));

const observationsBody = z.object({
  cameraId: uuid,
  observations: z.array(z.object({
    crossingId: uuid,
    frames: z.array(z.object({ frameId: uuid, offsetMs: z.number().int().min(-600_000).max(600_000) })).max(200),
    missingBefore: z.number().int().min(0).max(200),
    missingAfter: z.number().int().min(0).max(200),
    reason: z.enum(["expired", "not_capturing", "partial"]).nullable(),
    clockOffsetMs: z.number().int(),
    clockRttMs: z.number().int().min(0),
  })).min(1).max(50),
});

collectRaceRouter.post("/observations", route(async (req, res) => {
  const { raceUuid, userId } = await access(req);
  const body = observationsBody.parse(req.body);
  // The label comes from the race's own event, never from the phone. Deleted data is not brought back.
  const gone = store.deletedAt(raceUuid);
  const judged = new Map((await crossings(db, raceUuid, { ids: body.observations.map((o) => o.crossingId) })).filter((c) => c.at > gone).map((c) => [c.crossingId, c]));
  if (gone && !judged.size) return void res.json({ stored: 0, received: body.observations.length });
  store.ownCamera(raceUuid, body.cameraId, userId);
  let stored = 0;
  for (const o of body.observations) {
    const crossing = judged.get(o.crossingId);
    if (!crossing) continue; // not a judged crossing of this race
    const frames = o.frames.filter((f) => store.hasFrame(raceUuid, body.cameraId, f.frameId));
    await store.saveAnnotation(raceUuid, body.cameraId, {
      crossing, frames, missingBefore: o.missingBefore, missingAfter: o.missingAfter, reason: o.reason,
      clockOffsetMs: o.clockOffsetMs, clockRttMs: o.clockRttMs, uploadedAt: new Date().toISOString(),
    });
    stored++;
  }
  res.json({ stored, received: body.observations.length });
}));

const gapsBody = z.object({
  cameraId: uuid,
  gaps: z.array(z.object({ id: uuid, from: z.number().int().positive(), to: z.number().int().positive(), reason: z.enum(["hidden", "camera_lost", "storage_full", "evicted", "interrupted"]) })).min(1).max(100),
});

collectRaceRouter.post("/gaps", route(async (req, res) => {
  const { raceUuid, userId } = await access(req);
  const body = gapsBody.parse(req.body);
  const gone = store.deletedAt(raceUuid), kept = body.gaps.filter((g) => g.to > gone);
  if (kept.length) store.ownCamera(raceUuid, body.cameraId, userId);
  for (const gap of kept) await store.saveGap(raceUuid, body.cameraId, gap);
  res.json({ stored: kept.length });
}));

// ---- private administration -------------------------------------------------------------------------------------------

const TICKET_MINUTES = 10;
const key = () => createHmac("sha256", env.JWT_ACCESS_SECRET).update("commissaire:vision-collect:v1").digest();
const sign = (body: string) => createHmac("sha256", key()).update(body).digest("base64url");

export function exportTicket(userId: string, raceUuid: string, now = Date.now()): string {
  const body = `${userId}~${raceUuid}~${now + TICKET_MINUTES * 60_000}`;
  return `${Buffer.from(body).toString("base64url")}.${sign(body)}`;
}
export function readTicket(ticket: string, now = Date.now()): { userId: string; raceUuid: string } | null {
  const [p, got] = ticket.split(".");
  if (!p || !got) return null;
  const body = Buffer.from(p, "base64url").toString("utf8");
  const want = Buffer.from(sign(body)), have = Buffer.from(got);
  if (want.length !== have.length || !timingSafeEqual(want, have)) return null;
  const [userId, raceUuid, expires] = body.split("~");
  return userId && raceUuid && Number(expires) > now ? { userId, raceUuid } : null;
}

export const collectRouter = Router();

/** The browser downloads this as a plain link, so the signed ticket is in the path; the gate is checked again. */
collectRouter.get("/export/:ticket", route(async (req, res) => {
  const t = readTicket(String(req.params.ticket));
  if (!t || !(await isCollector(db, t.userId))) throw new ApiError(404, "not_found", "Not found");
  const judged = await crossings(db, t.raceUuid);
  const context = await raceContext(db, t.raceUuid);
  res.set("Content-Type", "application/x-tar");
  res.set("Content-Disposition", `attachment; filename="vision-dataset-${t.raceUuid}.tar"`);
  try {
    await writeExport(res, t.raceUuid, judged, context);
    res.end();
  } catch (err) {
    logger.warn({ err, raceUuid: t.raceUuid }, "dataset export stopped");
    res.destroy(); // a cut download must not look complete
  }
}));

const admin = Router();
admin.use(requireAuth);
admin.use((req, _res, next) => { requireCollector(db, authed(req).userId).then(() => next(), next); });

admin.get("/access", route(async (_req, res) => { res.json({ allowed: true, maxCameras: env.VISION_COLLECT_MAX_CAMERAS }); }));

admin.get("/races", route(async (_req, res) => {
  await store.sweepExpired();
  const datasets = [];
  for (const race of await store.listDirs(env.VISION_COLLECT_DIR)) datasets.push(await summary(race, await crossings(db, race)));
  res.json({ datasets: datasets.sort((a, b) => String(b.date).localeCompare(String(a.date))), storage: await store.storageInfo() });
}));

admin.post("/races/:raceUuid/export-ticket", route(async (req, res) => {
  const raceUuid = store.safeId(req.params.raceUuid);
  await logAudit(db, { raceUuid, actorUserId: authed(req).userId, action: "visionCollect.export", entityType: "race", entityId: raceUuid });
  res.json({ path: `/api/v1/collect/export/${exportTicket(authed(req).userId, raceUuid)}` });
}));

admin.delete("/races/:raceUuid", route(async (req, res) => {
  const raceUuid = store.safeId(req.params.raceUuid);
  if (!(await store.deleteDataset(raceUuid))) throw new ApiError(404, "not_found", "Not found");
  await logAudit(db, { raceUuid, actorUserId: authed(req).userId, action: "visionCollect.delete", entityType: "race", entityId: raceUuid });
  res.json({ deleted: true });
}));

collectRouter.use(admin);

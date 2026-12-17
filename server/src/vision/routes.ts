/**
 * VISION routes (beta). Phase 1: access only. Every route here goes through requireVision (404 when the module is off for
 * the race's customer) AFTER the normal race membership check, so a non-member learns nothing either way.
 */
import { Router } from "express";
import { db } from "../db/pool.js";
import { authed, requireAuth } from "../auth/auth.js";
import { route } from "../lib/core.js";
import { requireMember } from "../races/access.js";
import { DEFAULT_VISION_MODE } from "../../../src/shared/vision/modes.js";
import { visionForRace } from "./gate.js";

export const visionRouter = Router({ mergeParams: true });
visionRouter.use(requireAuth);

/** Does this race have VISION? Members only; a customer without VISION simply gets `enabled: false` (no detail). */
visionRouter.get("/", route(async (req, res) => {
  const raceUuid = String(req.params.raceUuid);
  await requireMember(db, raceUuid, authed(req).userId);
  const a = await visionForRace(db, raceUuid);
  res.json(a.enabled ? { enabled: true, maxCameras: a.maxCameras, mode: DEFAULT_VISION_MODE } : { enabled: false });
}));

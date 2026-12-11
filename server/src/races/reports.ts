/**
 * The race report (020): officials write observations; the creator or an admin chooses which go
 * into the final report and writes its comments and summary. Who may write is `access.report`
 * (any working role, judging on); who manages is `canManageRace`. Entries are never edited.
 */
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/pool.js";
import { authed, requireAuth } from "../auth/auth.js";
import { ApiError, route } from "../lib/core.js";
import { canManageRace } from "../../../src/shared/race/access.js";
import { requireMember, type Membership } from "./access.js";

export const reportsRouter = Router({ mergeParams: true });
reportsRouter.use(requireAuth);

const raceUuidOf = (req: { params: Record<string, unknown> }) => String(req.params.raceUuid);
const manages = (m: Membership) => canManageRace({ ...m, trial: m.trialUntil !== null });
const requireManage = (m: Membership) => {
  if (!manages(m)) throw new ApiError(403, "forbidden", "Only the race creator or an admin can prepare the final report");
};

const ENTRY = `id, "authorName", rider, location, body, "recordedAt", included`;

reportsRouter.get("/reports", route(async (req, res) => {
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId);
  const all = manages(m);
  const entries = await db.query(
    `SELECT ${ENTRY} FROM race_reports WHERE "raceUuid" = $1 AND ($2::boolean OR "authorUserId" = $3) ORDER BY "recordedAt", "createdAt"`,
    [m.raceUuid, all, m.userId],
  );
  const final = all
    ? await db.one(`SELECT comments, summary FROM race_report_final WHERE "raceUuid" = $1`, [m.raceUuid])
    : null;
  res.json({ entries, final: final ?? null, canAdd: !!m.access.report, canManage: all });
}));

const entryBody = z.object({
  id: z.string().uuid(),
  rider: z.string().trim().max(120).default(""),
  location: z.string().trim().max(120).default(""),
  body: z.string().trim().min(1).max(2000),
  recordedAt: z.string().datetime(),
});

reportsRouter.post("/reports", route(async (req, res) => {
  const body = entryBody.parse(req.body);
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId);
  if (!m.access.report) throw new ApiError(403, "forbidden", "Your role in this race does not allow adding reports");
  // The author's name is read from their account, never taken from the device.
  await db.query(
    `INSERT INTO race_reports (id, "raceUuid", "authorUserId", "authorName", rider, location, body, "recordedAt")
     SELECT $1, $2, u.id, COALESCE(NULLIF(u.name, ''), u.email, ''), $4, $5, $6, $7 FROM users u WHERE u.id = $3
     ON CONFLICT (id) DO NOTHING`,
    [body.id, m.raceUuid, m.userId, body.rider, body.location, body.body, body.recordedAt],
  );
  const entry = await db.one(
    `SELECT ${ENTRY} FROM race_reports WHERE id = $1 AND "raceUuid" = $2 AND "authorUserId" = $3`,
    [body.id, m.raceUuid, m.userId],
  );
  if (!entry) throw new ApiError(409, "id_taken", "This entry id is already used");
  res.status(201).json({ entry });
}));

reportsRouter.patch("/reports/:id", route(async (req, res) => {
  const { included } = z.object({ included: z.boolean() }).parse(req.body);
  const id = z.string().uuid().parse(req.params.id);
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId);
  requireManage(m);
  const done = await db.query(`UPDATE race_reports SET included = $3 WHERE id = $1 AND "raceUuid" = $2 RETURNING 1`, [id, m.raceUuid, included]);
  if (!done.length) throw new ApiError(404, "not_found", "No such report entry");
  res.json({ ok: true });
}));

reportsRouter.put("/report-final", route(async (req, res) => {
  const body = z.object({ comments: z.string().max(5000), summary: z.string().max(5000) }).parse(req.body);
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId);
  requireManage(m);
  const final = await db.one(
    `INSERT INTO race_report_final ("raceUuid", comments, summary, "updatedBy") VALUES ($1, $2, $3, $4)
     ON CONFLICT ("raceUuid") DO UPDATE SET comments = $2, summary = $3, "updatedBy" = $4, "updatedAt" = now()
     RETURNING comments, summary`,
    [m.raceUuid, body.comments, body.summary, m.userId],
  );
  res.json({ final });
}));

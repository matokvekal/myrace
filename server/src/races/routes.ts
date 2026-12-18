/**
 * Races: create, publish a local race, My Races, read (filtered per member),
 * catch-up, the actions endpoint, history, devices, delete and transfer.
 * Every route under /races/:raceUuid checks the caller's membership first (AD-20).
 */
import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { PUBLICATION_CONFIRMATION_VERSION } from "../../../src/shared/legal/versions.js";
import { recordAcceptance } from "../legal/acceptances.js";
import { authed, requireAuth } from "../auth/auth.js";
import { db, tx } from "../db/pool.js";
import { ApiError, randomCode, route } from "../lib/core.js";
import { closeRace, refreshMemberSockets, refreshRaceSockets } from "../realtime/socket.js";
import { canApproveCategory, canApproveRaceResults, canManageRace, categoryInScope, projectCategory, projectRace, projectRider, projectState, waveInScope } from "../../../src/shared/race/access.js";
import { APPROVAL_CONFIRM_WORD, approvalBlocker } from "../../../src/shared/race/approval.js";
import { approvalViews, resultsApprovalView, storeApproval, storeResultsApproval } from "./approvals.js";
import { categoryOfRider, deriveRider, rankRiders } from "../../../src/shared/race/engine.js";
import type { RaceState, SharedCategory, SharedRace, SharedRider } from "../../../src/shared/race/state.js";
import { DEFAULT_MIN_LAP_SECONDS } from "../../../src/shared/race/state.js";
import { accessSummary, isCreatorOf, loadMembership, raceNotFound, requireMember, requireOwner, requireManager } from "./access.js";
import { shareTokenFor } from "../public/shareToken.js";
import { isOfficial, processActions } from "./actions.js";
import { announceSeq, logServerEvent } from "./audit.js";
import { insertRace, loadState } from "./repo.js";
import { identitiesBefore, type IdentityEvent } from "./riderIdentities.js";
import { logAudit, raceAccountFor } from "../accounts/accounts.js";
import { bibCorrections, newCategory, newRider } from "./schemas.js";

export const racesRouter = Router();
racesRouter.use(requireAuth);

const nowIso = () => new Date().toISOString();

function blankRace(uuid: string, ownerUserId: string, info: Partial<SharedRace>): SharedRace {
  return {
    uuid, ownerUserId, raceId: null, owner: "", name: "", location: "", time: "", date: "", image: "", heat: "", status: "upcoming",
    type: "", raceType: "MTB", level: "", orgenizer: "", manager: "", phone: "", takanon: "", site: "", map: "", distance: 0,
    isActive: true, autoColor: null, leaderFinishAll: null, minLapSeconds: null, waveColors: null, mapCenter: null, mapZoom: null, trackPoints: null,
    mapMarkers: null, tracks: null, joinCode: randomCode(8), lastSeq: 0, createdAt: nowIso(), lastUpdateAt: nowIso(),
    ...info,
  };
}

const raceInfo = z
  .object({
    raceId: z.string().max(200).nullable(), owner: z.string().max(200), name: z.string().trim().min(1).max(200),
    location: z.string().max(300), time: z.string().max(50), date: z.string().max(50), image: z.string().max(2_000_000),
    heat: z.string().max(50), type: z.string().max(100), raceType: z.enum(["MTB", "Gravel"]).nullable(), level: z.string().max(100),
    orgenizer: z.string().max(200), manager: z.string().max(200), phone: z.string().max(50), takanon: z.string().max(100_000),
    site: z.string().max(500), map: z.string().max(2_000_000), distance: z.number(), isActive: z.boolean(),
    autoColor: z.boolean().nullable(), leaderFinishAll: z.boolean().nullable(),
    minLapSeconds: z.number().int().min(0).max(3600).nullable(),
    waveColors: z.record(z.string(), z.string()).nullable(), mapCenter: z.object({ lat: z.number(), lng: z.number() }).nullable(),
    mapZoom: z.number().nullable(), trackPoints: z.array(z.tuple([z.number(), z.number()])).nullable(),
    mapMarkers: z.array(z.any()).nullable(), tracks: z.array(z.any()).nullable(),
  })
  .partial()
  .required({ name: true });

/** Optional target account of a new race (0.2 P2-T4); default = my personal account. */
const accountChoice = z.object({ accountId: z.string().uuid().optional() });

/**
 * Inserts a new race under the chosen account (personal, or an active org where I'm staff —
 * else 403 not_org_staff). Creator/owner stay me. An org race is audited in audit_logs.
 */
async function insertRaceFor(d: import("../db/pool.js").Db, state: RaceState, userId: string, accountId: string | undefined) {
  const account = await raceAccountFor(d, userId, accountId);
  await insertRace(d, state, account.accountId);
  if (account.organization) {
    await logAudit(d, {
      accountId: account.accountId, raceUuid: state.race.uuid, actorUserId: userId, action: "organization.race_created",
      entityType: "race", entityId: state.race.uuid, data: { name: state.race.name },
    });
  }
}

async function addOwnerMembership(d: import("../db/pool.js").Db, raceUuid: string, userId: string) {
  await d.query(`INSERT INTO race_members ("raceUuid", "userId", roles, "addedBy") VALUES ($1, $2, '{admin}', $2)`, [raceUuid, userId]);
}

/** POST /races — a new, empty shared race owned by the caller. */
racesRouter.post("/", route(async (req, res) => {
  const info = raceInfo.parse(req.body);
  const { accountId } = accountChoice.parse(req.body);
  const userId = authed(req).userId;
  // A new race gets the current default minimum lap (180 s) unless it says otherwise.
  const state: RaceState = { race: blankRace(randomUUID(), userId, { minLapSeconds: DEFAULT_MIN_LAP_SECONDS, ...(info as Partial<SharedRace>) }), categories: {}, riders: {} };
  await tx(async (d) => {
    await insertRaceFor(d, state, userId, accountId);
    await addOwnerMembership(d, state.race.uuid, userId);
    await d.query(`INSERT INTO race_snapshots ("raceUuid", seq, data) VALUES ($1, 0, $2)`, [state.race.uuid, JSON.stringify(state)]);
  });
  res.status(201).json({ race: state.race });
}));

/**
 * POST /races/publish — share a local race (before any wave starts). The server
 * assigns the race uuid; categories and riders keep the uuids the Device made.
 * Contact data, "Keep as info" columns and ID numbers are never accepted (strict schemas).
 */
const publishBody = z.object({
  race: raceInfo,
  categories: z.array(newCategory).max(500),
  riders: z.array(newRider.extend({ checked: z.boolean().optional(), status: z.enum(["standing", "DNS"]).optional() })).max(5000),
  accountId: z.string().uuid().optional(),
  // Phase 2: duplicate bibs renumbered in the start list the race is created with (audited below).
  bibCorrections: bibCorrections.optional(),
});
racesRouter.post("/publish", route(async (req, res) => {
  const body = publishBody.parse(req.body);
  const userId = authed(req).userId;
  const raceUuid = randomUUID();
  const state: RaceState = { race: blankRace(raceUuid, userId, body.race as Partial<SharedRace>), categories: {}, riders: {} };
  for (const c of body.categories) {
    state.categories[c.uuid] = {
      uuid: c.uuid, raceUuid, name: c.name, subCategory: c.subCategory ?? null, laps: c.laps ?? null, startTime: c.startTime ?? null,
      isConnected: false, color: c.color ?? null, heat: c.heat ?? null, status: "upcoming", linkedFinish: null,
      linkGroup: c.linkGroup ?? null, ignored: false, rule80: c.rule80 ?? false, ruleLapped: c.ruleLapped ?? false, bibColor: c.bibColor ?? null, bibTextColor: c.bibTextColor ?? null,
      startedAt: null, finishedAt: null, importOrder: c.importOrder ?? null,
    } satisfies SharedCategory;
  }
  const bibs = body.riders.map((r) => r.bibNumber).filter((b) => b != null);
  const fixes = body.bibCorrections ?? [];
  for (const c of fixes) {
    const r = body.riders.find((x) => x.uuid === c.riderUuid);
    if (!r || r.bibNumber !== c.correctedBib || c.originalBib === c.correctedBib) throw new ApiError(400, "invalid", "A bib correction does not match its rider");
  }
  for (const r of body.riders) {
    state.riders[r.uuid] = {
      ...r, raceUuid, middleName: r.middleName ?? null, bibNumber: r.bibNumber ?? null, team: r.team ?? null, chipNumber: r.chipNumber ?? null,
      federation: r.federation ?? null, points: r.points ?? null, subCategory: r.subCategory ?? null, heat: r.heat ?? null,
      standing: r.standing ?? null, flag: r.flag ?? null, uciPoints: r.uciPoints ?? null, uciNumber: r.uciNumber ?? null,
      bibColor: r.bibColor ?? null, bibTextColor: r.bibTextColor ?? null,
      image: r.image ?? null, comment: r.comment ?? null, checked: r.checked ?? false, status: r.status ?? "standing",
      viewOrder: 0, raceStatus: "upcoming", timeStartRace: null, timeArrive: null, lapsCounter: 0, lapsDetails: [], totalLaps: 0,
      elapsedLastLap: null, elapsedTimeFromStart: null, distance: null, position_start: null, position_category: 0, position_race: 0,
      color: null, createdAt: nowIso(), updatedAt: nowIso(),
    } satisfies SharedRider;
  }
  for (const uuid of Object.keys(state.riders)) deriveRider(state, uuid, []);
  rankRiders(state);
  await tx(async (d) => {
    const clash = await d.one(
      `SELECT 1 FROM riders WHERE uuid = ANY($1::uuid[]) UNION ALL SELECT 1 FROM categories WHERE uuid = ANY($2::uuid[]) LIMIT 1`,
      [Object.keys(state.riders), Object.keys(state.categories)],
    );
    if (clash) throw new ApiError(409, "already_published", "This race was already published");
    await insertRaceFor(d, state, userId, body.accountId);
    await addOwnerMembership(d, raceUuid, userId);
    await d.query(`INSERT INTO race_snapshots ("raceUuid", seq, data) VALUES ($1, 0, $2)`, [raceUuid, JSON.stringify(state)]);
    if (fixes.length) await logServerEvent(d, raceUuid, userId, "RaceAdmin", { op: "bibsCorrectedAtImport", bibCorrections: fixes });
  });
  res.status(201).json({ race: state.race, duplicateBibs: bibs.length !== new Set(bibs).size });
}));

/**
 * GET /races — My Races: owned and joined, with my access in each. Soft-deleted
 * races and races I hid are left out and listed in `removed`, so my devices
 * delete their copies (and an offline device never brings one back).
 */
racesRouter.get("/", route(async (req, res) => {
  const userId = authed(req).userId;
  const rows = await db.query<{ uuid: string; deletedAt: Date | null; hidden: boolean; publishedAt: Date | null; accountId: string | null }>(
    `SELECT r.uuid, r."deletedAt", r."publishedAt", r."accountId", (h."userId" IS NOT NULL) AS hidden
     FROM races r
     LEFT JOIN race_members m ON m."raceUuid" = r.uuid AND m."userId" = $1 AND m."revokedAt" IS NULL
     LEFT JOIN race_hidden h ON h."raceUuid" = r.uuid AND h."userId" = $1
     WHERE r."ownerUserId" = $1 OR m.id IS NOT NULL ORDER BY r."lastUpdateAt" DESC`,
    [userId],
  );
  const out = [];
  const removed: string[] = [];
  for (const row of rows) {
    if (row.deletedAt || row.hidden) {
      removed.push(row.uuid);
      continue;
    }
    const m = await loadMembership(db, row.uuid, userId).catch(() => null);
    const state = await loadState(db, row.uuid);
    if (!m || m.revoked || !state) continue;
    out.push({ race: projectRace(m.access, state.race), access: accessSummary(m), published: canManageRace({ ...m, trial: m.trialUntil !== null }) ? row.publishedAt !== null : undefined, accountId: row.accountId });
  }
  res.json({ races: out, removed });
}));

/** GET /races/join/:code — the race behind a join code, for its members only. */
racesRouter.get("/join/:code", route(async (req, res) => {
  const r = await db.one<{ uuid: string }>(`SELECT uuid FROM races WHERE "joinCode" = $1`, [String(req.params.code).toUpperCase()]);
  if (!r) throw raceNotFound();
  await requireMember(db, r.uuid, authed(req).userId);
  res.json({ raceUuid: r.uuid });
}));

const raceUuidOf = (req: { params: Record<string, unknown> }) => String(req.params.raceUuid);

racesRouter.get("/:raceUuid", route(async (req, res) => {
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId);
  const state = await loadState(db, m.raceUuid);
  if (!state) throw raceNotFound();
  res.json({ race: projectRace(m.access, state.race), access: accessSummary(m) });
}));

/** GET /races/:raceUuid/snapshot — everything this member may see, and the sequence it is current to. */
racesRouter.get("/:raceUuid/snapshot", route(async (req, res) => {
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId);
  const state = await loadState(db, m.raceUuid);
  if (!state) throw raceNotFound();
  res.json({ lastSeq: state.race.lastSeq, access: accessSummary(m), ...projectState(m.access, state) });
}));

/**
 * GET /races/:raceUuid/changes?afterSeq=n — rows changed after n, filtered for
 * this member, plus removals. A Device far behind gets `snapshot: true` and
 * should download the snapshot instead.
 */
racesRouter.get("/:raceUuid/changes", route(async (req, res) => {
  const afterSeq = z.coerce.number().int().min(0).parse(req.query.afterSeq ?? 0);
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId);
  // ONE consistent snapshot: read separately, an Action committed between loadState and the
  // changedSeq queries listed a rider as changed but returned its OLDER row, with a lastSeq
  // the Device then believed it had — the newer lap was silently lost on that Device.
  const read = await tx(async (t) => {
    await t.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const state = await loadState(t, m.raceUuid);
    if (!state) throw raceNotFound();
    if (state.race.lastSeq - afterSeq > 5000) return { state, far: true as const };
    const riders = await t.query<{ uuid: string }>(`SELECT uuid FROM riders WHERE "raceUuid" = $1 AND "changedSeq" > $2`, [m.raceUuid, afterSeq]);
    const cats = await t.query<{ uuid: string }>(`SELECT uuid FROM categories WHERE "raceUuid" = $1 AND "changedSeq" > $2`, [m.raceUuid, afterSeq]);
    const raceChanged = await t.one(`SELECT 1 FROM races WHERE uuid = $1 AND "changedSeq" > $2`, [m.raceUuid, afterSeq]);
    const removed = await t.query<{ type: string; uuid: string; heat: number | null }>(
      `SELECT type, COALESCE(payload->>'riderUuid', payload->>'categoryUuid') AS uuid, heat FROM race_events
       WHERE "raceUuid" = $1 AND seq > $2 AND applied AND type IN ('RiderDeleted', 'CategoryDeleted')`,
      [m.raceUuid, afterSeq],
    );
    return { state, far: false as const, riders, cats, raceChanged, removed };
  });
  const { state } = read;
  if (read.far) return res.json({ snapshot: true, lastSeq: state.race.lastSeq });
  const { riders, cats, raceChanged, removed } = read;
  const visibleRemovals = removed.filter((r) => m.access.waves === null || waveInScope(m.access, r.heat));
  res.json({
    lastSeq: state.race.lastSeq,
    access: accessSummary(m),
    race: raceChanged ? projectRace(m.access, state.race) : undefined,
    categories: cats.map((c) => state.categories[c.uuid]).filter((c): c is SharedCategory => !!c && !!projectCategory(m.access, c)),
    riders: riders
      .map((r) => state.riders[r.uuid])
      .filter((r): r is SharedRider => !!r)
      .map((r) => projectRider(m.access, state, r))
      .filter((r) => r !== null),
    removedRiders: visibleRemovals.filter((r) => r.type === "RiderDeleted").map((r) => r.uuid),
    removedCategories: visibleRemovals.filter((r) => r.type === "CategoryDeleted").map((r) => r.uuid),
  });
}));

/** POST /races/:raceUuid/actions — a batch of Actions (≤ 100), in the Device's local order. */
racesRouter.post("/:raceUuid/actions", route(async (req, res) => {
  const body = z.object({ actions: z.array(z.unknown()).min(1).max(100) }).parse(req.body);
  // Only the owner changes a race (this phase): a member's access is read-only (races/access.ts
  // phaseAccess), so processActions refuses each of their Actions as "forbidden".
  const results = await processActions(raceUuidOf(req), authed(req).userId, body.actions);
  res.json({ results });
}));

/**
 * GET /races/:raceUuid/history?afterSeq&riderUuid — the action log. The full
 * audit (authors, devices) needs Team; a rider's own history needs a view of
 * that rider. Hidden waves are never included.
 */
racesRouter.get("/:raceUuid/history", route(async (req, res) => {
  const qs = z.object({ afterSeq: z.coerce.number().int().min(0).default(0), riderUuid: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(1000).default(500), scope: z.enum(["checkin", "organizer"]).optional() }).parse(req.query);
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId);
  const state = await loadState(db, m.raceUuid);
  if (!state) throw raceNotFound();
  if (qs.scope) {
    res.json({ events: await checkInHistory(m, state, qs.limit, qs.scope === "organizer") });
    return;
  }
  const audit = m.access.screens.team.view;
  if (qs.riderUuid) {
    const r = state.riders[qs.riderUuid];
    if (!r || !projectRider(m.access, state, r)) throw new ApiError(404, "not_found", "No such rider");
  } else if (!audit) {
    throw new ApiError(403, "forbidden", "The audit history needs access to Team");
  }
  const rows = await db.query<Record<string, unknown>>(
    `SELECT e.seq, e."actionId", e.type, e.payload, e.heat, e."deviceTime", e."clockOffsetMs", e."eventAt", e."clockCheck", e."serverReceivedAt", e.applied, e.reason,
            e."deviceId", e."userId", u.name AS "userName",
            EXISTS (SELECT 1 FROM race_events x WHERE x."raceUuid" = e."raceUuid" AND x.type = 'Undo'
                    AND (x.applied OR x."actionId" IN (SELECT unnest("includeActionIds") FROM official_versions WHERE "raceUuid" = e."raceUuid"))
                    AND x.payload->>'targetActionId' = e."actionId"::text) AS undone
     FROM race_events e LEFT JOIN users u ON u.id = e."userId"
     WHERE e."raceUuid" = $1 AND e.seq > $2 AND ($3::text IS NULL OR e.payload->>'riderUuid' = $3)
       AND ($4::int[] IS NULL OR e.heat IS NULL OR e.heat = ANY($4::int[]))
     ORDER BY e.seq LIMIT $5`,
    [m.raceUuid, qs.afterSeq, qs.riderUuid ?? null, m.access.waves, qs.limit],
  );
  res.json({
    // Without Team: the rider's own events, no authors/devices. actionId/undone/laps let a
    // corrector find (and undo) the latest lap correction (0.2).
    events: rows.map((e) => (audit ? e : {
      seq: e.seq, type: e.type, eventAt: e.eventAt, applied: e.applied, reason: e.reason, actionId: e.actionId, undone: e.undone,
      ...(e.type === "LapCountCorrection" ? { laps: (e.payload as { laps?: number }).laps } : {}),
    })),
  });
}));

/**
 * 0.3.3 — the RACE screen's Check-In changes, shared by every judge of the race (read-only).
 * Needs the Check-In screen (view), not Team: only applied start-list changes (status, bib,
 * name, added rider) of riders this member may see, with the author's display name. No device,
 * user id, phone or other rider fields. Only before the rider's wave started (GO).
 * Newest `limit`, returned oldest first.
 *
 * `scope=organizer` (TASK-028, the organizer's report) adds removed riders and category moves
 * under the same rules. A separate scope, so apps that only know `checkin` never receive them.
 */
async function checkInHistory(m: Awaited<ReturnType<typeof requireMember>>, state: RaceState, limit: number, organizer = false) {
  if (!m.access.screens.checkin.view) throw new ApiError(403, "forbidden", "Check-In changes need access to Check-In");
  const rows = await db.query<{ seq: number; type: string; payload: Record<string, unknown>; heat: number | null; eventAt: string; userName: string | null }>(
    `SELECT e.seq, e.type, e.payload, e.heat, e."eventAt", u.name AS "userName"
     FROM race_events e LEFT JOIN users u ON u.id = e."userId"
     WHERE e."raceUuid" = $1 AND e.applied
       AND (e.type IN ('StatusCorrection', 'RiderAdded') OR (e.type = 'RiderEdited' AND e.payload->'changes' ?| ARRAY['bibNumber', 'firstName', 'lastName'])
            OR (e.type = 'RidersImported' AND e.payload ? 'bibCorrections')
            OR (e.type = 'RaceAdmin' AND e.payload->>'op' = 'bibsCorrectedAtImport')
            OR ($4 AND (e.type = 'RiderDeleted' OR (e.type = 'RiderEdited' AND e.payload->'changes' ?| ARRAY['category', 'subCategory']))))
       AND ($2::int[] IS NULL OR e.heat IS NULL OR e.heat = ANY($2::int[]))
     ORDER BY e.seq DESC LIMIT $3`,
    [m.raceUuid, m.access.waves, limit, organizer],
  );
  const was = organizer ? await riderHistory(m.raceUuid) : null;
  const events = [];
  for (const e of rows.reverse()) {
    // Phase 2: one entry per bib the organizer renumbered at import (original → corrected, reason).
    if (e.type === "RidersImported" || e.type === "RaceAdmin") {
      const fixes = (e.payload as { bibCorrections?: { riderUuid: string; originalBib: number; correctedBib: number; reason: string }[] }).bibCorrections ?? [];
      for (const c of fixes) {
        const r = state.riders[c.riderUuid];
        if (!r || !projectRider(m.access, state, r)) continue;
        events.push({ seq: e.seq, type: "RidersImported", heat: r.heat ?? e.heat, eventAt: e.eventAt, userName: e.userName, riderUuid: c.riderUuid,
          bibNumber: c.correctedBib, originalBib: c.originalBib, reason: c.reason, firstName: r.firstName ?? null, lastName: r.lastName ?? null });
      }
      continue;
    }
    const p = e.payload as { riderUuid?: string; status?: string; changes?: { bibNumber?: unknown; firstName?: unknown; lastName?: unknown }; rider?: { uuid?: string; bibNumber?: unknown; firstName?: unknown; lastName?: unknown } };
    const riderUuid = e.type === "RiderAdded" ? p.rider?.uuid : p.riderUuid;
    const previous = was?.get(e.seq);
    // A removed rider (organizer scope): no row any more, so the identity from the log.
    const r = riderUuid ? state.riders[riderUuid] ?? (organizer ? removedRider(riderUuid, previous ?? p.rider) : undefined) : undefined;
    if (!riderUuid || !r || !projectRider(m.access, state, r)) continue;
    // Check-In changes only: what happened before the rider's wave went (not DNF/DSQ in the race).
    const startedAt = categoryOfRider(state, r)?.startedAt;
    if (startedAt != null && new Date(e.eventAt).getTime() >= startedAt) continue;
    const base = { seq: e.seq, type: e.type, heat: e.heat, eventAt: e.eventAt, userName: e.userName, riderUuid };
    if (e.type === "StatusCorrection") events.push({ ...base, status: p.status });
    else if (e.type === "RiderDeleted") {
      events.push({ ...base, heat: r.heat ?? e.heat, bibNumber: r.bibNumber ?? null, firstName: r.firstName ?? null, lastName: r.lastName ?? null, category: r.category ?? null });
    }
    else if (e.type === "RiderEdited") {
      const c = (p.changes ?? {}) as Record<string, unknown>;
      const moved = organizer && ("category" in c || "subCategory" in c);
      events.push({ ...base, ...(moved ? { category: c.category ?? previous?.category ?? null, previousCategory: previous?.category ?? null } : {}), bibNumber: c.bibNumber ?? null, ...("firstName" in c ? { firstName: c.firstName ?? null } : {}), ...("lastName" in c ? { lastName: c.lastName ?? null } : {}) });
    }
    else events.push({ ...base, bibNumber: p.rider?.bibNumber ?? null, firstName: p.rider?.firstName ?? null, lastName: p.rider?.lastName ?? null });
  }
  return events;
}

/** Riders as they were before each change, from the publish snapshot and the start-list events. */
async function riderHistory(raceUuid: string) {
  const seed = await db.one<{ data: RaceState }>(`SELECT data FROM race_snapshots WHERE "raceUuid" = $1 AND seq = 0`, [raceUuid]);
  const events = await db.query<IdentityEvent>(
    `SELECT seq, type, payload FROM race_events
     WHERE "raceUuid" = $1 AND applied AND type IN ('RiderAdded', 'RidersImported', 'RiderEdited', 'RiderNameCorrected', 'RiderDeleted')
     ORDER BY seq`,
    [raceUuid],
  );
  return identitiesBefore((seed?.data.riders ?? {}) as unknown as Record<string, Record<string, unknown>>, events);
}

const removedRider = (uuid: string, was: object | undefined): SharedRider | undefined =>
  was ? ({ uuid, ...was } as unknown as SharedRider) : undefined;

/** POST /races/:raceUuid/sync — a Device reports its cursor and queue (team sync view). */
racesRouter.post("/:raceUuid/sync", route(async (req, res) => {
  const body = z.object({ deviceId: z.string().min(1).max(100), lastSeq: z.number().int().min(0), pendingCount: z.number().int().min(0), appVersion: z.string().max(40).optional() }).parse(req.body);
  const m = await loadMembership(db, raceUuidOf(req), authed(req).userId);
  if (!m) throw raceNotFound();
  // Under the race row lock (FOR SHARE), so a race deleted meanwhile leaves no cursor behind.
  await tx(async (d) => {
    if (!(await d.one(`SELECT 1 FROM races WHERE uuid = $1 FOR SHARE`, [m.raceUuid]))) throw raceNotFound();
    await d.query(
      `INSERT INTO sync_cursors ("raceUuid", "deviceId", "userId", "lastSeq", "pendingCount", "appVersion", "lastSeenAt")
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT ("raceUuid", "deviceId") DO UPDATE SET "userId" = EXCLUDED."userId", "lastSeq" = EXCLUDED."lastSeq",
         "pendingCount" = EXCLUDED."pendingCount", "appVersion" = EXCLUDED."appVersion", "lastSeenAt" = now()`,
      [m.raceUuid, body.deviceId, m.userId, body.lastSeq, body.pendingCount, body.appVersion ?? null],
    );
  });
  const last = await db.one<{ lastSeq: number }>(`SELECT "lastSeq" FROM races WHERE uuid = $1`, [m.raceUuid]);
  res.json({ lastSeq: last?.lastSeq ?? 0, serverTime: Date.now() });
}));

/** GET /races/:raceUuid/devices — every Device's sync state (owner/admin team view). */
racesRouter.get("/:raceUuid/devices", route(async (req, res) => {
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId, ["team", "view"]);
  const rows = await db.query(
    `SELECT c."deviceId", c."userId", u.name AS "userName", c."lastSeq", c."pendingCount", c."appVersion", c."lastSeenAt"
     FROM sync_cursors c LEFT JOIN users u ON u.id = c."userId" WHERE c."raceUuid" = $1 ORDER BY c."lastSeenAt" DESC`,
    [m.raceUuid],
  );
  res.json({ devices: rows });
}));

/** POST /races/:raceUuid/join-code — a new join code (the old one stops working). */
racesRouter.post("/:raceUuid/join-code", route(async (req, res) => {
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId, ["team", "update"]);
  requireOwner(m);
  const code = randomCode(8);
  const seq = await tx(async (d) => {
    await d.query(`UPDATE races SET "joinCode" = $2 WHERE uuid = $1`, [m.raceUuid, code]);
    return logServerEvent(d, m.raceUuid, m.userId, "RaceAdmin", { op: "joinCodeRotated" });
  });
  await announceSeq(m.raceUuid, seq);
  res.json({ joinCode: code });
}));

/**
 * GET /races/:raceUuid/share-link — the race's public, read-only link token and
 * whether the race is published (owner or admin). Stable: the same race always gets the
 * same token. The link works ONLY while the race is published.
 */
racesRouter.get("/:raceUuid/share-link", route(async (req, res) => {
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId);
  requireManager(m);
  const r = await db.one<{ publishedAt: Date | null }>(`SELECT "publishedAt" FROM races WHERE uuid = $1`, [m.raceUuid]);
  res.json({ token: shareTokenFor(m.raceUuid), published: !!r?.publishedAt, publishedAt: r?.publishedAt ?? null });
}));

/** PUT /races/:raceUuid/publication { published } — publish / unpublish (owner or admin). Unpublish revokes public access at once. */
racesRouter.put("/:raceUuid/publication", route(async (req, res) => {
  const { published, confirmation, language } = z
    .object({ published: z.boolean(), confirmation: z.string().max(40).optional(), language: z.enum(["en", "he"]).default("en") })
    .parse(req.body);
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId);
  requireManager(m);
  const { r, seq } = await tx(async (d) => {
    const before = await d.one<{ publishedAt: Date | null }>(`SELECT "publishedAt" FROM races WHERE uuid = $1 FOR UPDATE`, [m.raceUuid]);
    const r = await d.one<{ publishedAt: Date | null }>(
      `UPDATE races SET "publishedAt" = CASE WHEN $2::boolean THEN COALESCE("publishedAt", now()) ELSE NULL END WHERE uuid = $1 RETURNING "publishedAt"`,
      [m.raceUuid, published],
    );
    // Audit only a real change (publishing a published race again changes nothing).
    const changed = !!before?.publishedAt !== published;
    // Becoming public needs the organizer's confirmation, recorded in the same transaction
    // (a missing or outdated one rolls the publication back).
    if (env.LEGAL_ACCEPTANCE_ENABLED && published && changed) {
      if (confirmation !== PUBLICATION_CONFIRMATION_VERSION) {
        throw new ApiError(400, "confirmation_required", "Confirm the publication permissions first. If you don't see the checkbox, reload the app.");
      }
      await recordAcceptance(d, { userId: m.userId, document: "publication", context: "publication", language, raceUuid: m.raceUuid });
    }
    const seq = changed ? await logServerEvent(d, m.raceUuid, m.userId, "RaceAdmin", { op: published ? "published" : "unpublished" }) : null;
    return { r, seq };
  });
  if (seq) await announceSeq(m.raceUuid, seq);
  res.json({ token: shareTokenFor(m.raceUuid), published: !!r?.publishedAt, publishedAt: r?.publishedAt ?? null });
}));

/**
 * PUT /races/:raceUuid/member-writes { enabled } — per race (0.2): let members (judges) change
 * race data according to their roles. Off by default = only the owner writes. Owner only;
 * audited; every joined device gets its new access at once.
 */
racesRouter.put("/:raceUuid/member-writes", route(async (req, res) => {
  const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId);
  requireOwner(m);
  const seq = await tx(async (d) => {
    const before = await d.one<{ memberWrites: boolean }>(`SELECT "memberWrites" FROM races WHERE uuid = $1 FOR UPDATE`, [m.raceUuid]);
    if (!before) throw raceNotFound();
    if (before.memberWrites === enabled) return null;
    await d.query(`UPDATE races SET "memberWrites" = $2 WHERE uuid = $1`, [m.raceUuid, enabled]);
    return logServerEvent(d, m.raceUuid, m.userId, "RaceAdmin", { op: "memberWritesChanged", enabled });
  });
  if (seq) {
    await refreshRaceSockets(m.raceUuid, m.userId);
    await announceSeq(m.raceUuid, seq);
  }
  res.json({ memberWrites: enabled });
}));

/**
 * GET /races/:raceUuid/approvals (0.3.5) — the official podium approval of each category the
 * member can see (re-checked against the current result), plus which categories THIS member may
 * approve now. Any member who sees the race.
 */
racesRouter.get("/:raceUuid/approvals", route(async (req, res) => {
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId);
  const state = await loadState(db, m.raceUuid);
  if (!state) throw raceNotFound();
  const visible = (uuid: string) => categoryInScope(m.access, state.categories[uuid]) && waveInScope(m.access, state.categories[uuid]?.heat ?? null);
  const approvals = (await approvalViews(db, state)).filter((a) => visible(a.categoryUuid));
  const canApprove = Object.values(state.categories)
    .filter((c) => !c.ignored && visible(c.uuid) && canApproveCategory(m.access, c) && !approvalBlocker(state, c.uuid))
    .map((c) => c.uuid);
  // 1.2.1: the race-wide approval (status + who/when) and whether THIS member may approve now.
  const resultsApproval = await resultsApprovalView(db, state);
  const official = await isOfficial(db, m.raceUuid);
  const canApproveResults = official && resultsApproval?.status !== "approved" && canApproveRaceResults({ ...m, trial: m.trialUntil !== null });
  res.json({ approvals, canApprove, resultsApproval, finalized: official, canApproveResults });
}));

/**
 * POST /races/:raceUuid/results-approval { confirm: "APPROVED" } (1.2.1) — the race-wide APPROVE
 * RESULTS: PROVISIONAL → OFFICIAL. Owner, admin or the APPROVE role (`canApproveRaceResults`), only after
 * Finish Race (an official version exists). Audited (RaceAdmin resultsApproved). Any later change
 * of the results withdraws it (invalidateChangedApprovals); approving again is allowed.
 */
racesRouter.post("/:raceUuid/results-approval", route(async (req, res) => {
  const body = z.object({ confirm: z.string() }).parse(req.body);
  if (body.confirm !== APPROVAL_CONFIRM_WORD) throw new ApiError(400, "invalid", `Type ${APPROVAL_CONFIRM_WORD} to approve`);
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId);
  if (!canApproveRaceResults({ ...m, trial: m.trialUntil !== null })) throw new ApiError(403, "forbidden", "Your role in this race does not allow approving results");
  const seq = await tx(async (d) => {
    const state = await loadState(d, m.raceUuid, true); // race row lock: no result change can slip in between
    if (!state) throw raceNotFound();
    if (!(await isOfficial(d, m.raceUuid))) throw new ApiError(409, "not_finished", "Finish the race before approving its results");
    return storeResultsApproval(d, state, m.userId);
  });
  await announceSeq(m.raceUuid, seq);
  const state = await loadState(db, m.raceUuid);
  res.status(201).json({ resultsApproval: await resultsApprovalView(db, state!) });
}));

/**
 * POST /races/:raceUuid/categories/:categoryUuid/approval { confirm: "APPROVED" } (0.3.5) —
 * approve a FINISHED category's results (shows its podium publicly as APPROVED). The word is
 * checked here, not only in the app. Permission: shared `canApproveCategory`. Audited
 * (RaceAdmin categoryApproved: who, when). Re-approving after an invalidation is allowed.
 */
racesRouter.post("/:raceUuid/categories/:categoryUuid/approval", route(async (req, res) => {
  const body = z.object({ confirm: z.string() }).parse(req.body);
  if (body.confirm !== APPROVAL_CONFIRM_WORD) throw new ApiError(400, "invalid", `Type ${APPROVAL_CONFIRM_WORD} to approve`);
  const categoryUuid = z.string().uuid().parse(req.params.categoryUuid);
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId);
  const seq = await tx(async (d) => {
    const state = await loadState(d, m.raceUuid, true); // race row lock: no result change can slip in between
    if (!state) throw raceNotFound();
    const cat = state.categories[categoryUuid];
    if (!cat || cat.ignored || !waveInScope(m.access, cat.heat ?? null) || !categoryInScope(m.access, cat)) throw new ApiError(404, "not_found", "Category not found");
    if (!canApproveCategory(m.access, cat)) throw new ApiError(403, "forbidden", "Your role in this race does not allow approving results");
    const blocker = approvalBlocker(state, categoryUuid);
    if (blocker) throw new ApiError(409, "not_finished", blocker);
    return storeApproval(d, state, categoryUuid, m.userId);
  });
  await announceSeq(m.raceUuid, seq);
  const state = await loadState(db, m.raceUuid);
  res.status(201).json({ approval: (await approvalViews(db, state!)).find((a) => a.categoryUuid === categoryUuid) ?? null });
}));

/** POST /races/:raceUuid/transfer — hand ownership to another active member (owner only). */
racesRouter.post("/:raceUuid/transfer", route(async (req, res) => {
  const { userId: target } = z.object({ userId: z.string().uuid() }).parse(req.body);
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId);
  requireOwner(m);
  const seq = await tx(async (d) => {
    // Race row lock first: a concurrent delete either finishes before (404) or waits.
    if (!(await d.one(`SELECT 1 FROM races WHERE uuid = $1 FOR UPDATE`, [m.raceUuid]))) throw raceNotFound();
    const ok = await d.one(`SELECT 1 FROM race_members WHERE "raceUuid" = $1 AND "userId" = $2 AND "revokedAt" IS NULL`, [m.raceUuid, target]);
    if (!ok) throw new ApiError(400, "invalid", "The new owner must be an active member of the race");
    // A trial user (014) expires and can't become a permanent account, so it can't own a race.
    if (await d.one(`SELECT 1 FROM temporary_users WHERE "userId" = $1`, [target])) {
      throw new ApiError(400, "invalid", "A trial judge can't become the race owner");
    }
    await d.query(`UPDATE races SET "ownerUserId" = $2 WHERE uuid = $1`, [m.raceUuid, target]);
    const auditSeq = await logServerEvent(d, m.raceUuid, m.userId, "RaceAdmin", { op: "ownerTransferred", from: m.userId, to: target });
    await d.query(
      `INSERT INTO race_members ("raceUuid", "userId", roles, "addedBy") VALUES ($1, $2, '{admin}', $2)
       ON CONFLICT ("raceUuid", "userId") DO UPDATE SET roles = '{admin}', "revokedAt" = NULL, "updatedAt" = now()`,
      [m.raceUuid, m.userId],
    );
    return auditSeq;
  });
  await refreshMemberSockets(m.raceUuid, m.userId);
  await refreshMemberSockets(m.raceUuid, target);
  // Announce exactly this entry's seq (never a later one read after commit: a device would skip it).
  await announceSeq(m.raceUuid, seq);
  res.json({ ownerUserId: target });
}));

/**
 * DELETE /races/:raceUuid — never removes rows (race history stays in PostgreSQL):
 *  - the race's ORIGINAL CREATOR deleting an ACTIVE race soft-deletes it for everyone
 *    (deletedAt; also unpublished; every device holding it is told to remove its copy).
 *    Ownership can be transferred; the right to delete can't (011). The creator needs no
 *    membership for this — a creator removed after a transfer can still delete;
 *  - a FINISHED race, or a delete by anyone else (the current owner after a transfer
 *    included), only hides the race from the requesting user's lists (race_hidden).
 * Both are recorded in the race's audit log. Answers { deleted: "race" | "hidden" }.
 */
racesRouter.delete("/:raceUuid", route(async (req, res) => {
  const userId = authed(req).userId;
  const raceUuid = raceUuidOf(req);
  const race = /^[0-9a-f-]{36}$/i.test(raceUuid)
    ? await db.one<{ status: string | null; ownerUserId: string; createdByUserId: string | null; deletedAt: Date | null }>(
      `SELECT status, "ownerUserId", "createdByUserId", "deletedAt" FROM races WHERE uuid = $1`, [raceUuid])
    : null;
  if (race && !race.deletedAt && isCreatorOf(race, userId) && race.status !== "finished") {
    const deleted = await tx(async (d) => {
      const n = await d.query(
        `UPDATE races SET "deletedAt" = now(), "deletedBy" = $2, "publishedAt" = NULL
         WHERE uuid = $1 AND "deletedAt" IS NULL AND status IS DISTINCT FROM 'finished'
           AND COALESCE("createdByUserId", "ownerUserId") = $2 RETURNING 1`,
        [raceUuid, userId],
      );
      if (n.length) await logServerEvent(d, raceUuid, userId, "RaceAdmin", { op: "deleted" });
      return n.length > 0;
    });
    if (deleted) {
      await closeRace(raceUuid);
      return res.json({ deleted: "race" });
    }
  }
  const m = await requireMember(db, raceUuid, userId);
  const seq = await tx(async (d) => {
    const n = await d.query(`INSERT INTO race_hidden ("userId", "raceUuid") VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1`, [userId, m.raceUuid]);
    return n.length ? logServerEvent(d, m.raceUuid, userId, "RaceAdmin", { op: "hidden" }) : null;
  });
  if (seq) await announceSeq(m.raceUuid, seq);
  res.json({ deleted: "hidden" });
}));

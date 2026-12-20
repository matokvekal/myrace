/**
 * Broadcast Studio API (018).
 *
 *  /studio/me                              my organizations and permissions
 *  /studio/orgs/:org/races[/:race]         planner: add, settings, assignments, emergency stop, preview
 *  /studio/orgs/:org/ads[/:id]             advertisements: save, file, publication, races
 *  /studio/orgs/:org/riders[/:id]          rider profiles: save, photo, consent, publication
 *  /studio/orgs/:org/log                   administrative changes + playback totals
 *  /media/:file                            published files (or a signed preview URL)
 *  /screen/plays                           playback totals from a venue screen
 *
 * Save changes the draft; Publish copies it to `published`, which is all a TV reads. Every change
 * writes audit_logs in the same transaction. Off unless BROADCAST_STUDIO_ENABLED.
 */
import express, { Router, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import {
  AD_KINDS, consentValid, DEFAULT_GUARDS, LIMITS, MAX_GUARDS, placementAccepts, STUDIO_PLACEMENT_IDS,
} from "../../../src/shared/broadcast/studio.js";
import { projectPublicState } from "../../../src/shared/race/access.js";
import { RACE_TIME_ZONE, scheduledStartMs } from "../../../src/shared/race/guestPolling.js";
import { logAudit } from "../accounts/accounts.js";
import { isUuid } from "../accounts/orgAccess.js";
import { authed, requireAuth } from "../auth/auth.js";
import { env } from "../config/env.js";
import { db, tx, type Db } from "../db/pool.js";
import { ApiError, route } from "../lib/core.js";
import { raceUuidFromShareToken, shareTokenFor } from "../public/shareToken.js";
import { loadState } from "../races/repo.js";
import { requirePermission, studioMember, studioMemberships, type StudioMember } from "./access.js";
import { checkUpload, dropUnused, MEDIA_FILE, mediaPath, previewAllowed, previewUrl, publishedUses, screenKey, screenKeyValid, storeFile } from "./media.js";
import {
  AD_COLUMNS, adSnapshot, compile, raceRow, RIDER_COLUMNS, riderSnapshot,
  type AdRow, type RaceBroadcastRow, type RiderRow,
} from "./payload.js";

const off = () => new ApiError(404, "not_found", "Not found");
const enabledOnly = (_req: Request, _res: Response, next: NextFunction) => next(env.BROADCAST_STUDIO_ENABLED ? undefined : off());

export const studioRouter = Router();
studioRouter.use(enabledOnly, requireAuth);

const idParam = (req: Request, name: string): string => {
  const v = req.params[name];
  if (!isUuid(v)) throw off();
  return v;
};
const json = (v: unknown) => JSON.stringify(v);
/** Key order independent: jsonb does not keep it. */
const canon = (v: unknown): string => {
  if (!v || typeof v !== "object") return json(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${k}:${canon(o[k])}`).join(",")}}`;
};
const same = (a: unknown, b: unknown) => canon(a) === canon(b);
const statusOf = (published: unknown, current: unknown) => (!published ? "draft" : same(published, current) ? "published" : "changed");

const audit = (d: Db, m: StudioMember, action: string, entityType: string, entityId: string, data: Record<string, unknown> = {}, raceUuid?: string) =>
  logAudit(d, { accountId: m.accountId, actorUserId: m.userId, action: `studio.${action}`, entityType, entityId, raceUuid, data });

/** Screens of every race that uses the item reload it. */
const bumpAd = (d: Db, accountId: string, id: string) =>
  d.query(`UPDATE race_broadcast SET rev = rev + 1, "updatedAt" = now() WHERE "accountId" = $1 AND $2::uuid = ANY("adIds")`, [accountId, id]);
const bumpRider = (d: Db, accountId: string, id: string) =>
  d.query(`UPDATE race_broadcast SET rev = rev + 1, "updatedAt" = now() WHERE "accountId" = $1 AND riders @> $2::jsonb`, [accountId, json([{ profileId: id }])]);

const usedBytes = async (d: Db, accountId: string) =>
  Number((await d.one<{ n: string }>(
    `SELECT (SELECT COALESCE(sum("fileBytes"), 0) FROM studio_ads WHERE "accountId" = $1)
          + (SELECT COALESCE(sum("photoBytes"), 0) FROM rider_profiles WHERE "accountId" = $1) AS n`,
    [accountId],
  ))!.n);

/** One upload at a time per organization, so the quota cannot be raced. */
async function checkQuota(d: Db, accountId: string, adding: number, replacing: number) {
  await d.query(`SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE`, [accountId]);
  if ((await usedBytes(d, accountId)) - replacing + adding > env.STUDIO_QUOTA_MB * 1024 * 1024) {
    throw new ApiError(413, "quota", `Storage limit of ${env.STUDIO_QUOTA_MB} MB reached`);
  }
}

const rawFile = express.raw({ type: () => true, limit: LIMITS.video + 1024 });

studioRouter.get("/me", route(async (req, res) => {
  res.json({ orgs: await studioMemberships(db, authed(req).userId) });
}));

const org = Router({ mergeParams: true });
studioRouter.use("/orgs/:org", org);

// ---------------------------------------------------------------- races

interface RaceHead {
  uuid: string;
  name: string;
  date: string | null;
  time: string | null;
  location: string | null;
  ownerUserId: string;
  accountId: string | null;
  publishedAt: Date | null;
}
const RACE_HEAD = `r.uuid, r.name, r.date, r.time, r.location, r."ownerUserId", r."accountId", r."publishedAt"`;

const startOf = (r: RaceHead) => scheduledStartMs(r) ?? Number.MAX_SAFE_INTEGER;
const byDate = (a: RaceHead, b: RaceHead) => startOf(a) - startOf(b) || a.name.localeCompare(b.name);
const head = (r: RaceHead) => ({ uuid: r.uuid, name: r.name, date: r.date, location: r.location, published: r.publishedAt !== null });

/** The race if this organization manages it, or may add it (the caller owns it / it is the organization's). */
async function raceFor(d: Db, m: StudioMember, raceUuid: string, lock = false): Promise<{ race: RaceHead; row: RaceBroadcastRow | null }> {
  const race = await d.one<RaceHead>(`SELECT ${RACE_HEAD} FROM races r WHERE r.uuid = $1 AND r."deletedAt" IS NULL`, [raceUuid]);
  const row = race ? await raceRow(d, raceUuid, lock) : null;
  const mine = !!race && (race.ownerUserId === m.userId || race.accountId === m.accountId);
  if (!race || (row ? row.accountId !== m.accountId : !mine)) throw off();
  return { race, row };
}

org.get("/races", route(async (req, res) => {
  const m = await studioMember(db, req);
  const linked = await db.query<RaceHead & Pick<RaceBroadcastRow, "enabled" | "stopped" | "adIds" | "riders">>(
    `SELECT ${RACE_HEAD}, b.enabled, b.stopped, b."adIds", b.riders FROM race_broadcast b JOIN races r ON r.uuid = b."raceUuid"
     WHERE b."accountId" = $1 AND r."deletedAt" IS NULL`,
    [m.accountId],
  );
  const available = await db.query<RaceHead>(
    `SELECT ${RACE_HEAD} FROM races r WHERE r."deletedAt" IS NULL AND (r."ownerUserId" = $1 OR r."accountId" = $2)
       AND NOT EXISTS (SELECT 1 FROM race_broadcast b WHERE b."raceUuid" = r.uuid)`,
    [m.userId, m.accountId],
  );
  res.json({
    races: linked.sort(byDate).map((r) => ({ ...head(r), enabled: r.enabled, stopped: r.stopped, ads: r.adIds.length, riders: r.riders.length })),
    available: available.sort(byDate).map(head),
  });
}));

const settingsView = (row: RaceBroadcastRow) => ({
  enabled: row.enabled, stopped: row.stopped, leaders: row.leaders, selected: row.selected,
  breakEveryMin: row.breakEveryMin, spotlightEveryMin: row.spotlightEveryMin, spotlightSec: row.spotlightSec,
  guards: { beforeMin: row.guardBeforeMin, afterGoMin: row.guardAfterMin, finishSec: row.guardFinishSec },
  adIds: row.adIds, riders: row.riders,
});

org.get("/races/:race", route(async (req, res) => {
  const m = await studioMember(db, req);
  const raceUuid = idParam(req, "race");
  const { race, row } = await raceFor(db, m, raceUuid);
  const state = await loadState(db, raceUuid);
  if (!state) throw off();
  res.json({
    ...head(race),
    broadcast: row && settingsView(row),
    // Public race data only (names, bibs, categories): what the TV link already shows.
    state: projectPublicState(state),
    share: race.publishedAt ? { token: shareTokenFor(raceUuid), screenKey: screenKey(raceUuid) } : null,
  });
}));

const guard = (k: keyof typeof DEFAULT_GUARDS) => z.number().int().min(DEFAULT_GUARDS[k]).max(MAX_GUARDS[k]);
const raceBody = z
  .object({
    enabled: z.boolean(),
    stopped: z.boolean(),
    leaders: z.boolean(),
    selected: z.boolean(),
    breakEveryMin: z.number().int().min(2).max(60),
    spotlightEveryMin: z.number().int().min(1).max(30),
    spotlightSec: z.number().int().min(6).max(20),
    guards: z.object({ beforeMin: guard("beforeMin"), afterGoMin: guard("afterGoMin"), finishSec: guard("finishSec") }).strict(),
    adIds: z.array(z.string().uuid()).max(40),
    riders: z.array(z.object({ riderUuid: z.string().uuid(), profileId: z.string().uuid(), selected: z.boolean() }).strict()).max(200),
  })
  .partial()
  .strict();
type RaceBody = z.infer<typeof raceBody>;

const NEW_ROW = {
  enabled: false, stopped: false, leaders: false, selected: false, breakEveryMin: 5, spotlightEveryMin: 3, spotlightSec: 10,
  guardBeforeMin: DEFAULT_GUARDS.beforeMin, guardAfterMin: DEFAULT_GUARDS.afterGoMin, guardFinishSec: DEFAULT_GUARDS.finishSec,
  adIds: [] as string[], riders: [] as RaceBroadcastRow["riders"], rev: 0,
};

/** The row as it would be after `body`: permission and ownership of every assigned item checked. */
async function applied(d: Db, m: StudioMember, raceUuid: string, row: RaceBroadcastRow, body: RaceBody): Promise<RaceBroadcastRow> {
  const { guards, ...rest } = body;
  const next: RaceBroadcastRow = {
    ...row, ...rest,
    ...(guards ? { guardBeforeMin: guards.beforeMin, guardAfterMin: guards.afterGoMin, guardFinishSec: guards.finishSec } : {}),
  };
  if (!same(next.adIds, row.adIds)) {
    requirePermission(m, "ads");
    next.adIds = [...new Set(next.adIds)];
    const n = await d.one<{ n: number }>(`SELECT count(*)::int AS n FROM studio_ads WHERE "accountId" = $1 AND id = ANY($2::uuid[])`, [m.accountId, next.adIds]);
    if (n!.n !== next.adIds.length) throw new ApiError(400, "invalid", "Unknown advertisement");
  }
  const ridersChanged = !same(next.riders, row.riders);
  if (ridersChanged || next.leaders !== row.leaders || next.selected !== row.selected) requirePermission(m, "riders");
  if (ridersChanged) {
    const profiles = new Set(next.riders.map((x) => x.profileId));
    const riders = new Set(next.riders.map((x) => x.riderUuid));
    if (profiles.size !== next.riders.length || riders.size !== next.riders.length) throw new ApiError(400, "invalid", "A rider or profile is assigned twice");
    const p = await d.one<{ n: number }>(`SELECT count(*)::int AS n FROM rider_profiles WHERE "accountId" = $1 AND id = ANY($2::uuid[])`, [m.accountId, [...profiles]]);
    // Only new links must be on the start list: a rider removed from the race later must not block saving.
    const added = next.riders.filter((x) => !row.riders.some((o) => o.riderUuid === x.riderUuid)).map((x) => x.riderUuid);
    const r = await d.one<{ n: number }>(`SELECT count(*)::int AS n FROM riders WHERE "raceUuid" = $1 AND uuid = ANY($2::uuid[])`, [raceUuid, added]);
    if (p!.n !== profiles.size || r!.n !== added.length) throw new ApiError(400, "invalid", "Unknown rider or profile");
  }
  return next;
}

const SAVED = ["enabled", "stopped", "leaders", "selected", "breakEveryMin", "spotlightEveryMin", "spotlightSec", "guardBeforeMin", "guardAfterMin", "guardFinishSec", "adIds", "riders"] as const;

org.put("/races/:race", route(async (req, res) => {
  const body = raceBody.parse(req.body ?? {});
  const raceUuid = idParam(req, "race");
  await tx(async (d) => {
    const m = await studioMember(d, req);
    let { row } = await raceFor(d, m, raceUuid, true);
    if (!row) {
      await d.query(`INSERT INTO race_broadcast ("raceUuid", "accountId") VALUES ($1, $2) ON CONFLICT ("raceUuid") DO NOTHING`, [raceUuid, m.accountId]);
      row = (await raceRow(d, raceUuid, true))!;
      if (row.accountId !== m.accountId) throw off();
      await audit(d, m, "race_added", "race_broadcast", raceUuid, {}, raceUuid);
    }
    const before = row;
    const next = await applied(d, m, raceUuid, before, body);
    const changed = SAVED.filter((k) => !same(before[k], next[k]));
    if (!changed.length) return;
    await d.query(
      `UPDATE race_broadcast SET ${SAVED.map((k, i) => `"${k}" = $${i + 2}`).join(", ")}, rev = rev + 1, "updatedAt" = now() WHERE "raceUuid" = $1`,
      [raceUuid, ...SAVED.map((k) => (k === "riders" ? json(next.riders) : next[k]))],
    );
    if (changed.includes("stopped")) await audit(d, m, next.stopped ? "stopped" : "resumed", "race_broadcast", raceUuid, {}, raceUuid);
    const rest = changed.filter((k) => k !== "stopped");
    if (rest.length) {
      // Assignments are logged as counts; settings as before → after.
      const data = Object.fromEntries(rest.map((k) => (k === "adIds" || k === "riders" ? [k, [before[k].length, next[k].length]] : [k, [before[k], next[k]]])));
      await audit(d, m, "race_saved", "race_broadcast", raceUuid, data, raceUuid);
    }
  });
  res.json({ ok: true });
}));

org.delete("/races/:race", route(async (req, res) => {
  const raceUuid = idParam(req, "race");
  await tx(async (d) => {
    const m = await studioMember(d, req);
    const { row } = await raceFor(d, m, raceUuid, true);
    if (!row) throw off();
    await d.query(`DELETE FROM race_broadcast WHERE "raceUuid" = $1`, [raceUuid]);
    await audit(d, m, "race_removed", "race_broadcast", raceUuid, {}, raceUuid);
  });
  res.status(204).end();
}));

/** The content as the (possibly unsaved) planner form would give it. Writes nothing. */
org.post("/races/:race/preview", route(async (req, res) => {
  const body = raceBody.parse(req.body ?? {});
  const m = await studioMember(db, req);
  const raceUuid = idParam(req, "race");
  const { row } = await raceFor(db, m, raceUuid);
  const base: RaceBroadcastRow = row ?? { ...NEW_ROW, raceUuid, accountId: m.accountId };
  const next = await applied(db, m, raceUuid, base, body);
  res.json(next.stopped || !next.enabled ? { rev: next.rev, stopped: next.stopped, settings: null, ads: [], riders: [] } : await compile(db, next, true));
}));

// ---------------------------------------------------------------- advertisements

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const adBody = z
  .object({
    name: z.string().trim().min(1).max(80),
    kind: z.enum(AD_KINDS),
    body: z.string().trim().max(200).nullable(),
    placements: z.array(z.enum(STUDIO_PLACEMENT_IDS as [string, ...string[]])).max(6),
    durationSec: z.number().int().min(5).max(20),
    minIntervalMin: z.number().int().min(1).max(240).nullable(),
    startsOn: date,
    endsOn: date,
  })
  .strict();

const adOf = async (d: Db, m: StudioMember, id: string) => {
  const a = await d.one<AdRow>(`SELECT ${AD_COLUMNS} FROM studio_ads WHERE id = $1 AND "accountId" = $2 FOR UPDATE`, [id, m.accountId]);
  if (!a) throw off();
  return a;
};

const adView = (a: AdRow, races: string[]) => ({
  id: a.id, name: a.name, kind: a.kind, body: a.body, placements: a.placements, durationSec: a.durationSec,
  minIntervalMin: a.minIntervalMin, startsOn: a.startsOn, endsOn: a.endsOn, fileBytes: a.fileBytes,
  fileUrl: a.file ? previewUrl(a.file) : null, status: statusOf(a.published, adSnapshot(a)), races,
});

org.get("/ads", route(async (req, res) => {
  const m = await studioMember(db, req);
  const ads = await db.query<AdRow>(`SELECT ${AD_COLUMNS} FROM studio_ads WHERE "accountId" = $1 ORDER BY "createdAt", id`, [m.accountId]);
  const links = await db.query<{ raceUuid: string; adIds: string[] }>(`SELECT "raceUuid", "adIds" FROM race_broadcast WHERE "accountId" = $1`, [m.accountId]);
  res.json({
    ads: ads.map((a) => adView(a, links.filter((l) => l.adIds.includes(a.id)).map((l) => l.raceUuid))),
    usedBytes: await usedBytes(db, m.accountId),
    quotaBytes: env.STUDIO_QUOTA_MB * 1024 * 1024,
  });
}));

const checkAd = (b: z.infer<typeof adBody>) => {
  const wrong = b.placements.find((p) => !placementAccepts(p, b.kind));
  if (wrong) throw new ApiError(400, "invalid", `${wrong} does not accept ${b.kind}`);
};

org.post("/ads", route(async (req, res) => {
  const b = adBody.parse(req.body);
  checkAd(b);
  const id = await tx(async (d) => {
    const m = await studioMember(d, req, "ads");
    const row = await d.one<{ id: string }>(
      `INSERT INTO studio_ads ("accountId", name, kind, body, placements, "durationSec", "minIntervalMin", "startsOn", "endsOn")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [m.accountId, b.name, b.kind, b.body, b.placements, b.durationSec, b.minIntervalMin, b.startsOn, b.endsOn],
    );
    await audit(d, m, "ad_created", "studio_ad", row!.id, { name: b.name });
    return row!.id;
  });
  res.status(201).json({ id });
}));

org.put("/ads/:id", route(async (req, res) => {
  const b = adBody.parse(req.body);
  checkAd(b);
  const old = await tx(async (d) => {
    const m = await studioMember(d, req, "ads");
    const a = await adOf(d, m, idParam(req, "id"));
    // Another type: the old file no longer fits.
    const keep = a.kind === b.kind;
    await d.query(
      `UPDATE studio_ads SET name = $2, kind = $3, body = $4, placements = $5, "durationSec" = $6, "minIntervalMin" = $7, "startsOn" = $8, "endsOn" = $9,
         file = $10, "fileBytes" = $11, "updatedAt" = now() WHERE id = $1`,
      [a.id, b.name, b.kind, b.body, b.placements, b.durationSec, b.minIntervalMin, b.startsOn, b.endsOn, keep ? a.file : null, keep ? a.fileBytes : 0],
    );
    await audit(d, m, "ad_saved", "studio_ad", a.id, { name: b.name });
    return keep ? null : a.file;
  });
  await dropUnused(db, old);
  res.json({ ok: true });
}));

org.put("/ads/:id/file", rawFile, route(async (req, res) => {
  const old = await tx(async (d) => {
    const m = await studioMember(d, req, "ads");
    const a = await adOf(d, m, idParam(req, "id"));
    if (a.kind === "text") throw new ApiError(400, "invalid", "A text advertisement has no file");
    const f = checkUpload(req.body, a.kind, a.kind === "video" ? LIMITS.video : LIMITS.image);
    await checkQuota(d, m.accountId, f.bytes.length, a.fileBytes);
    const file = await storeFile(f.bytes, f.type);
    await d.query(`UPDATE studio_ads SET file = $2, "fileBytes" = $3, "updatedAt" = now() WHERE id = $1`, [a.id, file, f.bytes.length]);
    await audit(d, m, "ad_file_uploaded", "studio_ad", a.id, { name: a.name, bytes: f.bytes.length });
    return a.file;
  });
  await dropUnused(db, old);
  res.json({ ok: true });
}));

const publication = z.object({ published: z.boolean() }).strict();

org.put("/ads/:id/publication", route(async (req, res) => {
  const { published } = publication.parse(req.body);
  const old = await tx(async (d) => {
    const m = await studioMember(d, req, "ads");
    const a = await adOf(d, m, idParam(req, "id"));
    if (published) {
      if (!a.placements.length) throw new ApiError(400, "incomplete", "Choose where on TV it appears");
      if (a.kind === "text" ? !a.body : !a.file) throw new ApiError(400, "incomplete", a.kind === "text" ? "Enter the text" : "Upload the file first");
    }
    await d.query(`UPDATE studio_ads SET published = $2, "updatedAt" = now() WHERE id = $1`, [a.id, published ? json(adSnapshot(a)) : null]);
    await bumpAd(d, m.accountId, a.id);
    await audit(d, m, published ? "ad_published" : "ad_unpublished", "studio_ad", a.id, { name: a.name });
    return a.published?.file;
  });
  await dropUnused(db, old);
  res.json({ ok: true });
}));

/** "Assign races" on the advertisement screen: the same assignment the planner edits. */
org.put("/ads/:id/races", route(async (req, res) => {
  const { raceUuids } = z.object({ raceUuids: z.array(z.string().uuid()).max(200) }).strict().parse(req.body);
  await tx(async (d) => {
    const m = await studioMember(d, req, "ads");
    const a = await adOf(d, m, idParam(req, "id"));
    const races = await d.query<{ raceUuid: string; adIds: string[] }>(`SELECT "raceUuid", "adIds" FROM race_broadcast WHERE "accountId" = $1 FOR UPDATE`, [m.accountId]);
    for (const r of races) {
      const want = raceUuids.includes(r.raceUuid);
      if (want === r.adIds.includes(a.id)) continue;
      await d.query(
        `UPDATE race_broadcast SET "adIds" = $2, rev = rev + 1, "updatedAt" = now() WHERE "raceUuid" = $1`,
        [r.raceUuid, want ? [...r.adIds, a.id] : r.adIds.filter((x) => x !== a.id)],
      );
      await audit(d, m, want ? "ad_assigned" : "ad_unassigned", "studio_ad", a.id, { name: a.name }, r.raceUuid);
    }
  });
  res.json({ ok: true });
}));

org.delete("/ads/:id", route(async (req, res) => {
  const files = await tx(async (d) => {
    const m = await studioMember(d, req, "ads");
    const a = await adOf(d, m, idParam(req, "id"));
    await bumpAd(d, m.accountId, a.id);
    await d.query(`UPDATE race_broadcast SET "adIds" = array_remove("adIds", $2::uuid) WHERE "accountId" = $1`, [m.accountId, a.id]);
    await d.query(`DELETE FROM studio_ads WHERE id = $1`, [a.id]);
    await audit(d, m, "ad_deleted", "studio_ad", a.id, { name: a.name });
    return [a.file, a.published?.file];
  });
  await dropUnused(db, ...files);
  res.status(204).end();
}));

// ---------------------------------------------------------------- rider profiles

const riderBody = z
  .object({
    firstName: z.string().trim().min(1).max(60),
    lastName: z.string().trim().min(1).max(60),
    birthYear: z.number().int().min(1900).max(2100).nullable(),
    gender: z.enum(["female", "male"]).nullable(),
    team: z.string().trim().max(80).nullable(),
    biography: z.string().trim().max(300).nullable(),
    achievements: z.array(z.object({ title: z.string().trim().min(1).max(80), year: z.string().regex(/^\d{4}$/).optional() }).strict()).max(10),
  })
  .strict();

const riderOf = async (d: Db, m: StudioMember, id: string) => {
  const r = await d.one<RiderRow>(`SELECT ${RIDER_COLUMNS} FROM rider_profiles WHERE id = $1 AND "accountId" = $2 FOR UPDATE`, [id, m.accountId]);
  if (!r) throw off();
  return r;
};

const riderView = (r: RiderRow, races: string[]) => ({
  id: r.id, firstName: r.firstName, lastName: r.lastName, birthYear: r.birthYear, gender: r.gender, team: r.team,
  biography: r.biography, achievements: r.achievements, photoUrl: r.photo ? previewUrl(r.photo) : null,
  consent: r.consentAt ? { by: r.consentBy, guardian: r.consentGuardian, at: r.consentAt } : null,
  consentValid: consentValid(r), status: statusOf(r.published, riderSnapshot(r)), races,
});

/** Profiles need the rider content permission: they hold birth years and consent. */
org.get("/riders", route(async (req, res) => {
  const m = await studioMember(db, req, "riders");
  const rows = await db.query<RiderRow>(`SELECT ${RIDER_COLUMNS} FROM rider_profiles WHERE "accountId" = $1 ORDER BY "lastName", "firstName", id`, [m.accountId]);
  const links = await db.query<{ raceUuid: string; riders: { profileId: string }[] }>(`SELECT "raceUuid", riders FROM race_broadcast WHERE "accountId" = $1`, [m.accountId]);
  res.json({ riders: rows.map((r) => riderView(r, links.filter((l) => l.riders.some((x) => x.profileId === r.id)).map((l) => l.raceUuid))) });
}));

org.post("/riders", route(async (req, res) => {
  const b = riderBody.parse(req.body);
  const id = await tx(async (d) => {
    const m = await studioMember(d, req, "riders");
    const row = await d.one<{ id: string }>(
      `INSERT INTO rider_profiles ("accountId", "firstName", "lastName", "birthYear", gender, team, biography, achievements)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [m.accountId, b.firstName, b.lastName, b.birthYear, b.gender, b.team, b.biography, json(b.achievements)],
    );
    await audit(d, m, "rider_created", "rider_profile", row!.id);
    return row!.id;
  });
  res.status(201).json({ id });
}));

org.put("/riders/:id", route(async (req, res) => {
  const b = riderBody.parse(req.body);
  const old = await tx(async (d) => {
    const m = await studioMember(d, req, "riders");
    const r = await riderOf(d, m, idParam(req, "id"));
    await d.query(
      `UPDATE rider_profiles SET "firstName" = $2, "lastName" = $3, "birthYear" = $4, gender = $5, team = $6, biography = $7, achievements = $8, "updatedAt" = now() WHERE id = $1`,
      [r.id, b.firstName, b.lastName, b.birthYear, b.gender, b.team, b.biography, json(b.achievements)],
    );
    // Which fields changed, never their values: a profile can later be erased (append-only log).
    const fields = (Object.keys(b) as (keyof typeof b)[]).filter((k) => !same(r[k], b[k]));
    if (fields.length) await audit(d, m, "rider_saved", "rider_profile", r.id, { fields });
    // A corrected birth year may mean the consent is no longer enough: off air at once.
    if (r.published && !consentValid({ ...r, birthYear: b.birthYear })) {
      await d.query(`UPDATE rider_profiles SET published = NULL WHERE id = $1`, [r.id]);
      await bumpRider(d, m.accountId, r.id);
      await audit(d, m, "rider_unpublished", "rider_profile", r.id, { reason: "consent" });
      return r.published.file;
    }
    return null;
  });
  await dropUnused(db, old);
  res.json({ ok: true });
}));

org.put("/riders/:id/file", rawFile, route(async (req, res) => {
  const old = await tx(async (d) => {
    const m = await studioMember(d, req, "riders");
    const r = await riderOf(d, m, idParam(req, "id"));
    const f = checkUpload(req.body, "image", LIMITS.photo);
    await checkQuota(d, m.accountId, f.bytes.length, r.photoBytes);
    const file = await storeFile(f.bytes, f.type);
    await d.query(`UPDATE rider_profiles SET photo = $2, "photoBytes" = $3, "updatedAt" = now() WHERE id = $1`, [r.id, file, f.bytes.length]);
    await audit(d, m, "rider_photo_uploaded", "rider_profile", r.id, { bytes: f.bytes.length });
    return r.photo;
  });
  await dropUnused(db, old);
  res.json({ ok: true });
}));

const consentBody = z.object({ by: z.string().trim().min(2).max(80), guardian: z.boolean() }).strict();

org.put("/riders/:id/consent", route(async (req, res) => {
  const b = consentBody.parse(req.body);
  await tx(async (d) => {
    const m = await studioMember(d, req, "riders");
    const r = await riderOf(d, m, idParam(req, "id"));
    if (!consentValid({ birthYear: r.birthYear, consentAt: new Date(), consentGuardian: b.guardian })) {
      throw new ApiError(400, "guardian_required", "A minor (or unknown birth year) needs a parent or guardian");
    }
    await d.query(`UPDATE rider_profiles SET "consentBy" = $2, "consentGuardian" = $3, "consentAt" = now(), "updatedAt" = now() WHERE id = $1`, [r.id, b.by, b.guardian]);
    await audit(d, m, "rider_consent_recorded", "rider_profile", r.id, { guardian: b.guardian });
  });
  res.json({ ok: true });
}));

org.delete("/riders/:id/consent", route(async (req, res) => {
  const old = await tx(async (d) => {
    const m = await studioMember(d, req, "riders");
    const r = await riderOf(d, m, idParam(req, "id"));
    await d.query(`UPDATE rider_profiles SET "consentBy" = NULL, "consentGuardian" = false, "consentAt" = NULL, published = NULL, "updatedAt" = now() WHERE id = $1`, [r.id]);
    await bumpRider(d, m.accountId, r.id);
    await audit(d, m, "rider_consent_withdrawn", "rider_profile", r.id);
    return r.published?.file;
  });
  await dropUnused(db, old);
  res.status(204).end();
}));

org.put("/riders/:id/publication", route(async (req, res) => {
  const { published } = publication.parse(req.body);
  const old = await tx(async (d) => {
    const m = await studioMember(d, req, "riders");
    const r = await riderOf(d, m, idParam(req, "id"));
    if (published && !consentValid(r)) throw new ApiError(400, "no_consent", "Publishing needs valid consent");
    await d.query(`UPDATE rider_profiles SET published = $2, "updatedAt" = now() WHERE id = $1`, [r.id, published ? json(riderSnapshot(r)) : null]);
    await bumpRider(d, m.accountId, r.id);
    await audit(d, m, published ? "rider_published" : "rider_unpublished", "rider_profile", r.id);
    return r.published?.file;
  });
  await dropUnused(db, old);
  res.json({ ok: true });
}));

org.delete("/riders/:id", route(async (req, res) => {
  const files = await tx(async (d) => {
    const m = await studioMember(d, req, "riders");
    const r = await riderOf(d, m, idParam(req, "id"));
    await bumpRider(d, m.accountId, r.id);
    await d.query(
      `UPDATE race_broadcast SET riders = COALESCE((SELECT jsonb_agg(x) FROM jsonb_array_elements(riders) x WHERE x->>'profileId' <> $2), '[]'::jsonb) WHERE "accountId" = $1`,
      [m.accountId, r.id],
    );
    await d.query(`DELETE FROM rider_profiles WHERE id = $1`, [r.id]);
    await audit(d, m, "rider_deleted", "rider_profile", r.id);
    return [r.photo, r.published?.file];
  });
  await dropUnused(db, ...files);
  res.status(204).end();
}));

// ---------------------------------------------------------------- activity log

org.get("/log", route(async (req, res) => {
  const m = await studioMember(db, req);
  // Item names are looked up now: rider names are never copied into the log.
  const item = (id: string) => `COALESCE(
    (SELECT name FROM studio_ads WHERE id::text = ${id}),
    (SELECT "firstName" || ' ' || "lastName" FROM rider_profiles WHERE id::text = ${id}))`;
  const changes = await db.query(
    `SELECT l."createdAt" AS at, u.name AS who, substr(l.action, 8) AS action, r.name AS race, l."raceUuid", l.data,
       COALESCE(${item(`l."entityId"`)}, l.data->>'name') AS item
     FROM audit_logs l LEFT JOIN users u ON u.id = l."actorUserId" LEFT JOIN races r ON r.uuid = l."raceUuid"
     WHERE l."accountId" = $1 AND l.action LIKE 'studio.%' ORDER BY l."createdAt" DESC, l.id LIMIT 500`,
    [m.accountId],
  );
  const plays = await db.query(
    `SELECT p.day::text AS day, p."raceUuid", r.name AS race, p.placement, p.plays, p.seconds, ${item(`p."itemId"::text`)} AS item
     FROM broadcast_plays p LEFT JOIN races r ON r.uuid = p."raceUuid"
     WHERE p."accountId" = $1 ORDER BY p.day DESC, r.name, item LIMIT 500`,
    [m.accountId],
  );
  res.json({ changes, plays });
}));

// ---------------------------------------------------------------- media + venue screens

export const mediaRouter = Router();
mediaRouter.get("/:file", enabledOnly, route(async (req, res) => {
  const file = String(req.params.file);
  if (!MEDIA_FILE.test(file)) throw off();
  const preview = previewAllowed(file, req.query.e, req.query.s);
  if (!preview && !(await publishedUses(db, file))) throw off();
  // Short: a withdrawn rider photo must not live on in caches.
  res.set("Cache-Control", preview ? "no-store" : "public, max-age=300");
  res.removeHeader("Vary");
  await new Promise<void>((done, fail) => res.sendFile(mediaPath(file), { cacheControl: false }, (e) => (e ? fail(off()) : done())));
}));

export const screenRouter = Router();
screenRouter.use(enabledOnly, rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false }));

const playsBody = z
  .object({
    token: z.string().max(80),
    key: z.string().max(40),
    plays: z
      .array(z.object({ itemId: z.string().uuid(), placement: z.enum(["break", "spotlight"]), plays: z.number().int().min(1).max(100), seconds: z.number().int().min(0).max(2000) }).strict())
      .min(1)
      .max(100),
  })
  .strict();

screenRouter.post("/plays", route(async (req, res) => {
  const b = playsBody.parse(req.body);
  const raceUuid = raceUuidFromShareToken(b.token);
  if (!raceUuid || !screenKeyValid(raceUuid, b.key)) throw off();
  const race = await db.one(`SELECT 1 FROM races WHERE uuid = $1 AND "publishedAt" IS NOT NULL AND "deletedAt" IS NULL`, [raceUuid]);
  const row = race ? await raceRow(db, raceUuid) : null;
  if (!row) throw off();
  const known = new Set([...row.adIds, ...row.riders.map((r) => r.profileId)]);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: RACE_TIME_ZONE }).format(new Date());
  await tx(async (d) => {
    for (const p of b.plays.filter((x) => known.has(x.itemId))) {
      await d.query(
        `INSERT INTO broadcast_plays ("raceUuid", "accountId", "itemId", day, placement, plays, seconds) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT ("raceUuid", "itemId", day, placement) DO UPDATE SET plays = broadcast_plays.plays + EXCLUDED.plays, seconds = broadcast_plays.seconds + EXCLUDED.seconds`,
        [raceUuid, row.accountId, p.itemId, day, p.placement, p.plays, p.seconds],
      );
    }
  });
  res.status(204).end();
}));

/**
 * Platform administration (slice 1). Platform admins only (404 for everyone else).
 *  GET /admin/me · /customers (+/:id usage) · /users · /races — read-only, paged, filtered.
 *  GET|PUT /admin/customers/:id/entitlements (the only write; audited with previous and new values).
 * No route here grants admin rights. Every change is in audit_logs, in the same transaction.
 * Suspension and limit enforcement are NOT active yet.
 */
import { Router } from "express";
import { z } from "zod";
import { logAudit } from "../accounts/accounts.js";
import { isUuid } from "../accounts/orgAccess.js";
import { authed, requireAuth } from "../auth/auth.js";
import { db, tx } from "../db/pool.js";
import { ApiError, route } from "../lib/core.js";
import { ENTITLEMENTS, entitlementDefaults, entitlementError } from "../../../src/shared/entitlements.js";
import { resolveEntitlements } from "./entitlements.js";
import { isPlatformAdmin, requirePlatformAdmin } from "./platformAdmin.js";

export const adminRouter = Router();
adminRouter.use(requireAuth);

adminRouter.get("/me", route(async (req, res) => {
  res.json({ platformAdmin: await isPlatformAdmin(db, authed(req).userId) });
}));

// EVERY route below this line is platform-admin only (404 for anyone else). A new route is protected by default.
adminRouter.use((req, res, next) => {
  requirePlatformAdmin(db, req).then((id) => { res.locals.adminId = id; next(); }, next);
});

adminRouter.get("/dashboard", route(async (_req, res) => {
  const one = async (sql: string) => (await db.one<{ n: number }>(sql))!.n;
  const [customers, activeCustomers, users, activeUsers, races, activeRaces, publishedRaces, deletedRaces, accounts] = await Promise.all([
    one(`SELECT count(*)::int AS n FROM accounts`),
    one(`SELECT count(*)::int AS n FROM accounts WHERE status = 'active'`),
    one(`SELECT count(*)::int AS n FROM users`),
    one(`SELECT count(*)::int AS n FROM users WHERE "isActive"`),
    one(`SELECT count(*)::int AS n FROM races WHERE "deletedAt" IS NULL`),
    one(`SELECT count(*)::int AS n FROM races WHERE "deletedAt" IS NULL AND status = 'running'`),
    one(`SELECT count(*)::int AS n FROM races WHERE "deletedAt" IS NULL AND "publishedAt" IS NOT NULL`),
    one(`SELECT count(*)::int AS n FROM races WHERE "deletedAt" IS NOT NULL`),
    one(`SELECT count(*)::int AS n FROM accounts`),
  ]);
  const rows = await db.query<{ key: string; on: number; off: number }>(
    `SELECT key, count(*) FILTER (WHERE value = 'true'::jsonb)::int AS "on", count(*) FILTER (WHERE value = 'false'::jsonb)::int AS off
     FROM account_entitlements WHERE key LIKE 'module.%' OR key = 'tvConnect' GROUP BY key`);
  const modules = ENTITLEMENTS.filter((e) => e.kind === "boolean" && (e.key.startsWith("module.") || e.key === "tvConnect")).map((e) => {
    const r = rows.find((x) => x.key === e.key);
    return { key: e.key, label: e.label, customers: e.default === true ? accounts - (r?.off ?? 0) : (r?.on ?? 0) };
  });
  const storageBytes = (await db.one<{ n: string }>(`SELECT COALESCE(sum("fileBytes"), 0)::text AS n FROM studio_ads`))!.n;
  // Storage counts Studio ad files only: other storage is not measured yet.
  res.json({ customers, activeCustomers, users, activeUsers, races, activeRaces, publishedRaces, deletedRaces, modules, storage: { bytes: Number(storageBytes), partial: true, source: "studio_ads" } });
}));

adminRouter.get("/audit", route(async (req, res) => {
  const p = Page.extend({
    action: z.string().max(60).optional(),
    account: z.string().uuid().optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }).parse(req.query);
  const where = `($1 = '' OR l.action ILIKE '%' || $1 || '%' OR l."entityType" ILIKE '%' || $1 || '%' OR u.email ILIKE '%' || $1 || '%')
     AND ($2::text IS NULL OR l.action = $2) AND ($3::uuid IS NULL OR l."accountId" = $3)
     AND ($4::date IS NULL OR l."createdAt" >= $4::date) AND ($5::date IS NULL OR l."createdAt" < $5::date + 1)`;
  const args = [p.q, p.action ?? null, p.account ?? null, p.from ?? null, p.to ?? null];
  const from = `FROM audit_logs l LEFT JOIN users u ON u.id = l."actorUserId" LEFT JOIN accounts a ON a.id = l."accountId"`;
  const total = (await db.one<{ n: number }>(`SELECT count(*)::int AS n ${from} WHERE ${where}`, args))!.n;
  const entries = await db.query(
    `SELECT l.id, l."createdAt", l.action, l."entityType", l."entityId", l."accountId", a.name AS "accountName",
            l."actorUserId", u.email AS "actorEmail", l.data
     ${from} WHERE ${where} ORDER BY l."createdAt" DESC LIMIT $6 OFFSET $7`,
    [...args, p.pageSize, offset(p)],
  );
  const actions = (await db.query<{ action: string }>(`SELECT DISTINCT action FROM audit_logs ORDER BY action LIMIT 100`)).map((r) => r.action);
  res.json({ entries, actions, total, page: p.page, pageSize: p.pageSize });
}));

const Page = z.object({
  q: z.string().max(80).default("").transform((v) => v.trim()),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
const offset = (p: { page: number; pageSize: number }) => (p.page - 1) * p.pageSize;

adminRouter.get("/customers", route(async (req, res) => {
  const p = Page.extend({ type: z.enum(["personal", "organization"]).optional(), status: z.enum(["pending", "active", "suspended"]).optional() }).parse(req.query);
  const where = `($1 = '' OR COALESCE(u.name, a.name) ILIKE '%' || $1 || '%' OR a.slug ILIKE '%' || $1 || '%')
     AND ($2::text IS NULL OR a.type = $2) AND ($3::text IS NULL OR a.status = $3)`;
  const args = [p.q, p.type ?? null, p.status ?? null];
  const total = (await db.one<{ n: number }>(`SELECT count(*)::int AS n FROM accounts a LEFT JOIN users u ON u.id = a."personalUserId" WHERE ${where}`, args))!.n;
  const customers = await db.query(
    `SELECT a.id, a.type, COALESCE(u.name, a.name) AS name, a.slug, a.status, a."createdAt",
            (SELECT count(*)::int FROM account_members m WHERE m."accountId" = a.id AND m.status = 'active') AS members,
            (SELECT count(*)::int FROM races r WHERE r."accountId" = a.id) AS races
     FROM accounts a LEFT JOIN users u ON u.id = a."personalUserId"
     WHERE ${where} ORDER BY a."createdAt" DESC LIMIT $4 OFFSET $5`,
    [...args, p.pageSize, offset(p)],
  );
  res.json({ customers, total, page: p.page, pageSize: p.pageSize });
}));

adminRouter.get("/customers/:id", route(async (req, res) => {
  await customer(String(req.params.id));
  const id = String(req.params.id);
  const account = await db.one(
    `SELECT a.id, a.type, COALESCE(u.name, a.name) AS name, a.slug, a.status, a.description, a.contact, a."createdAt"
     FROM accounts a LEFT JOIN users u ON u.id = a."personalUserId" WHERE a.id = $1`, [id]);
  const usage = await db.one(
    `SELECT (SELECT count(*)::int FROM account_members WHERE "accountId" = $1 AND status = 'active') AS members,
            (SELECT count(*)::int FROM races WHERE "accountId" = $1 AND "deletedAt" IS NULL) AS races,
            (SELECT count(*)::int FROM races WHERE "accountId" = $1 AND "deletedAt" IS NULL AND status = 'running') AS "racesRunning",
            (SELECT count(*)::int FROM races WHERE "accountId" = $1 AND "deletedAt" IS NULL AND "publishedAt" IS NOT NULL) AS "racesPublished",
            (SELECT count(*)::int FROM riders x JOIN races r ON r.uuid = x."raceUuid" WHERE r."accountId" = $1 AND r."deletedAt" IS NULL) AS riders,
            (SELECT COALESCE(max(c), 0)::int FROM (SELECT count(*) AS c FROM riders x JOIN races r ON r.uuid = x."raceUuid" WHERE r."accountId" = $1 AND r."deletedAt" IS NULL GROUP BY r.uuid) t) AS "maxRidersPerRace",
            (SELECT COALESCE(sum("fileBytes"), 0)::bigint FROM studio_ads WHERE "accountId" = $1) AS "storageBytes",
            (SELECT max("lastUpdateAt") FROM races WHERE "accountId" = $1) AS "lastActivity"`, [id]);
  res.json({ account, usage, catalog: ENTITLEMENTS, ...(await resolveEntitlements(db, id)) });
}));

adminRouter.get("/users", route(async (req, res) => {
  const p = Page.extend({ active: z.enum(["true", "false"]).optional() }).parse(req.query);
  const where = `($1 = '' OR u.email ILIKE '%' || $1 || '%' OR u.name ILIKE '%' || $1 || '%') AND ($2::boolean IS NULL OR u."isActive" = $2)`;
  const args = [p.q, p.active === undefined ? null : p.active === "true"];
  const total = (await db.one<{ n: number }>(`SELECT count(*)::int AS n FROM users u WHERE ${where}`, args))!.n;
  const users = await db.query(
    `SELECT u.id, u.email, u.name, u."isActive", u."createdAt",
            (SELECT count(*)::int FROM account_members m WHERE m."userId" = u.id AND m.status = 'active') AS organizations,
            (SELECT count(*)::int FROM races r WHERE r."ownerUserId" = u.id AND r."deletedAt" IS NULL) AS "racesOwned",
            EXISTS (SELECT 1 FROM platform_admins pa WHERE pa."userId" = u.id AND pa."revokedAt" IS NULL) AS "platformAdmin"
     FROM users u WHERE ${where} ORDER BY u."createdAt" DESC LIMIT $3 OFFSET $4`,
    [...args, p.pageSize, offset(p)],
  );
  res.json({ users, total, page: p.page, pageSize: p.pageSize });
}));

adminRouter.get("/races", route(async (req, res) => {
  const p = Page.extend({
    status: z.enum(["upcoming", "running", "finished"]).optional(),
    published: z.enum(["true", "false"]).optional(),
    deleted: z.enum(["true", "false"]).default("false"),
    account: z.string().uuid().optional(),
  }).parse(req.query);
  const where = `($1 = '' OR r.name ILIKE '%' || $1 || '%' OR u.email ILIKE '%' || $1 || '%')
     AND ($2::text IS NULL OR r.status = $2)
     AND ($3::boolean IS NULL OR (r."publishedAt" IS NOT NULL) = $3)
     AND ((r."deletedAt" IS NOT NULL) = $4)
     AND ($5::uuid IS NULL OR r."accountId" = $5)`;
  const args = [p.q, p.status ?? null, p.published === undefined ? null : p.published === "true", p.deleted === "true", p.account ?? null];
  const from = `FROM races r JOIN users u ON u.id = r."ownerUserId" LEFT JOIN accounts a ON a.id = r."accountId"`;
  const total = (await db.one<{ n: number }>(`SELECT count(*)::int AS n ${from} WHERE ${where}`, args))!.n;
  const races = await db.query(
    `SELECT r.uuid, r.name, r.date, r.status, r."raceType", r."createdAt", r."lastUpdateAt", r."publishedAt", r."deletedAt",
            u.email AS "ownerEmail", a.name AS "accountName", r."accountId",
            (SELECT count(*)::int FROM riders x WHERE x."raceUuid" = r.uuid) AS riders
     ${from} WHERE ${where} ORDER BY r."createdAt" DESC LIMIT $6 OFFSET $7`,
    [...args, p.pageSize, offset(p)],
  );
  res.json({ races, total, page: p.page, pageSize: p.pageSize });
}));

async function customer(id: string) {
  if (!isUuid(id) || !(await db.one(`SELECT 1 FROM accounts WHERE id = $1`, [id]))) throw new ApiError(404, "not_found", "No such customer");
}

adminRouter.get("/customers/:id/entitlements", route(async (req, res) => {
  await customer(String(req.params.id));
  res.json({ catalog: ENTITLEMENTS, ...(await resolveEntitlements(db, String(req.params.id))) });
}));

const Body = z.object({ values: z.record(z.string(), z.unknown()).refine((v) => Object.keys(v).length > 0 && Object.keys(v).length <= ENTITLEMENTS.length) });

adminRouter.put("/customers/:id/entitlements", route(async (req, res) => {
  const actor = String(res.locals.adminId);
  await customer(String(req.params.id));
  const { values } = Body.parse(req.body);
  const id = String(req.params.id);
  for (const [k, v] of Object.entries(values)) {
    const err = entitlementError(k, v);
    if (err) throw new ApiError(400, "invalid", err);
  }
  await tx(async (t) => {
    const before = (await resolveEntitlements(t, id)).values;
    for (const [k, v] of Object.entries(values)) {
      if (v === null) await t.query(`DELETE FROM account_entitlements WHERE "accountId" = $1 AND key = $2`, [String(req.params.id), k]);
      else
        await t.query(
          `INSERT INTO account_entitlements ("accountId", key, value, "updatedBy") VALUES ($1, $2, $3::jsonb, $4)
           ON CONFLICT ("accountId", key) DO UPDATE SET value = EXCLUDED.value, "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = now()`,
          [String(req.params.id), k, JSON.stringify(v), actor],
        );
    }
    await logAudit(t, { accountId: String(req.params.id), actorUserId: actor, action: "entitlementsChanged", entityType: "account", entityId: String(req.params.id), data: { changes: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { from: before[k], to: v === null ? entitlementDefaults()[k] : v }])) } });
  });
  res.json({ catalog: ENTITLEMENTS, ...(await resolveEntitlements(db, String(req.params.id))) });
}));

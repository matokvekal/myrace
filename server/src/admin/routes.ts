/**
 * Platform administration (slice 1). Platform admins only (404 for everyone else).
 *  GET /admin/me · GET /admin/customers · GET|PUT /admin/customers/:id/entitlements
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

adminRouter.get("/customers", route(async (req, res) => {
  await requirePlatformAdmin(db, req);
  const q = z.object({ q: z.string().max(80).default("") }).parse(req.query).q.trim();
  const customers = await db.query(
    `SELECT a.id, a.type, COALESCE(u.name, a.name) AS name, a.slug, a.status, a."createdAt",
            (SELECT count(*)::int FROM account_members m WHERE m."accountId" = a.id AND m.status = 'active') AS members,
            (SELECT count(*)::int FROM races r WHERE r."accountId" = a.id) AS races
     FROM accounts a LEFT JOIN users u ON u.id = a."personalUserId"
     WHERE ($1 = '' OR COALESCE(u.name, a.name) ILIKE '%' || $1 || '%' OR a.slug ILIKE '%' || $1 || '%')
     ORDER BY a."createdAt" DESC LIMIT 200`,
    [q],
  );
  res.json({ customers });
}));

async function customer(id: string) {
  if (!isUuid(id) || !(await db.one(`SELECT 1 FROM accounts WHERE id = $1`, [id]))) throw new ApiError(404, "not_found", "No such customer");
}

adminRouter.get("/customers/:id/entitlements", route(async (req, res) => {
  await requirePlatformAdmin(db, req);
  await customer(String(req.params.id));
  res.json({ catalog: ENTITLEMENTS, ...(await resolveEntitlements(db, String(req.params.id))) });
}));

const Body = z.object({ values: z.record(z.string(), z.unknown()).refine((v) => Object.keys(v).length > 0 && Object.keys(v).length <= ENTITLEMENTS.length) });

adminRouter.put("/customers/:id/entitlements", route(async (req, res) => {
  const actor = await requirePlatformAdmin(db, req);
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

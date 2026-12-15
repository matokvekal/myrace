/** Platform admin (023): who may enter, no escalation, entitlement validation, audit, defaults, master switch. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { grantPlatformAdmin } from "../../src/admin/platformAdmin";
import { resolveEntitlements } from "../../src/admin/entitlements";
import { db } from "../../src/db/pool";
import { api, auth, newUser, startServer, stopServer, type TestUser } from "./helpers";

let admin: TestUser, other: TestUser, org: string;
const put = (u: TestUser, id: string, values: unknown) => api().put(`/api/v1/admin/customers/${id}/entitlements`).set(auth(u.token)).send({ values });

beforeAll(async () => {
  await startServer();
  admin = await newUser("Root");
  other = await newUser("Other");
  org = (await db.one<{ id: string }>(`INSERT INTO accounts (type, name, status) VALUES ('organization', 'Club', 'active') RETURNING id`))!.id;
});
afterAll(stopServer);

describe("platform admin", () => {
  it("migration 023 records itself, so the deploy gate sees it as applied", async () => {
    const { missingMigrations } = await import("../../src/db/migrate");
    const { pool } = await import("../../src/db/pool");
    expect(await missingMigrations(pool)).toEqual([]);
    expect(await db.one(`SELECT 1 FROM schema_migrations WHERE version = '023-platform-admin-entitlements'`)).toBeTruthy();
  });
  it("grants only an existing user with a verified email", async () => {
    expect(await grantPlatformAdmin(db, "nobody@x.test")).toBe(false);
    await db.query(`UPDATE user_identities SET "emailVerified" = false WHERE "userId" = $1`, [admin.id]);
    expect(await grantPlatformAdmin(db, admin.email)).toBe(false);
    await db.query(`UPDATE user_identities SET "emailVerified" = true WHERE "userId" = $1`, [admin.id]);
    expect(await grantPlatformAdmin(db, admin.email)).toBe(true);
  });
  it("answers 404 to everyone else and offers no way to grant rights", async () => {
    expect((await api().get("/api/v1/admin/customers")).status).toBe(401);
    expect((await api().get("/api/v1/admin/customers").set(auth(other.token))).status).toBe(404);
    expect((await put(other, org, { "module.camera": true })).status).toBe(404);
    expect((await api().post("/api/v1/admin/admins").set(auth(admin.token)).send({ userId: other.id })).status).toBe(404);
    expect((await api().get("/api/v1/admin/me").set(auth(other.token))).body.platformAdmin).toBe(false);
    expect((await api().get("/api/v1/admin/me").set(auth(admin.token))).body.platformAdmin).toBe(true);
  });
  it("a deactivated admin loses access", async () => {
    const g = await newUser("Gone");
    await db.query(`UPDATE user_identities SET "emailVerified" = true WHERE "userId" = $1`, [g.id]);
    await grantPlatformAdmin(db, g.email);
    expect((await api().get("/api/v1/admin/customers").set(auth(g.token))).status).toBe(200);
    await db.query(`UPDATE platform_admins SET "revokedAt" = now() WHERE "userId" = $1`, [g.id]);
    expect((await api().get("/api/v1/admin/customers").set(auth(g.token))).status).toBe(404);
  });
});

describe("entitlements", () => {
  it("defaults leave existing customers unchanged and new modules off", async () => {
    const r = await api().get(`/api/v1/admin/customers/${org}/entitlements`).set(auth(admin.token));
    expect(r.status).toBe(200);
    expect(r.body.values["module.camera"]).toBe(false);
    expect(r.body.values["module.xc"]).toBe(true);
    expect(r.body.values["module.relay"]).toBe(false);
    expect(r.body.values["limit.races"]).toBeNull();
  });
  it("validates keys, types and limits server-side, writing nothing on error", async () => {
    for (const bad of [{ nope: true }, { "module.camera": "yes" }, { "limit.races": -3 }, { "limit.races": 2.5 }, { "module.xc": true, "limit.riders": "x" }]) {
      expect((await put(admin, org, bad)).status).toBe(400);
    }
    expect((await resolveEntitlements(db, org)).values["module.xc"]).toBe(true);
  });
  it("saves, audits, and null resets to the default", async () => {
    expect((await put(admin, org, { "module.camera": true, "limit.races": 5 })).status).toBe(200);
    expect((await resolveEntitlements(db, org)).values).toMatchObject({ "module.camera": true, "limit.races": 5 });
    const log = await db.one<{ data: { changes: Record<string, { from: unknown; to: unknown }> } }>(
      `SELECT data FROM audit_logs WHERE "accountId" = $1 AND action = 'entitlementsChanged' AND "actorUserId" = $2 ORDER BY "createdAt" DESC LIMIT 1`, [org, admin.id]);
    expect(log!.data.changes).toEqual({ "module.camera": { from: false, to: true }, "limit.races": { from: null, to: 5 } });
    await put(admin, org, { "module.camera": null, "limit.races": null });
    expect((await resolveEntitlements(db, org)).values).toMatchObject({ "module.camera": false, "limit.races": null });
  });
  it("404 for an unknown customer", async () => {
    expect((await put(admin, "00000000-0000-4000-8000-000000000000", { "module.xc": true })).status).toBe(404);
  });
});

describe("read-only lists (slice 2)", () => {
  const get = (u: TestUser, path: string) => api().get(`/api/v1/admin${path}`).set(auth(u.token));
  it("404 for non-admins on every list", async () => {
    for (const p of ["/customers", `/customers/${org}`, "/users", "/races"]) expect((await get(other, p)).status).toBe(404);
  });
  it("paginates and filters", async () => {
    const all = await get(admin, "/users?pageSize=1&page=1");
    expect(all.body.users).toHaveLength(1);
    expect(all.body.total).toBeGreaterThan(1);
    const one = await get(admin, `/users?q=${encodeURIComponent(other.email)}`);
    expect(one.body.users.map((u: { id: string }) => u.id)).toEqual([other.id]);
    expect((await get(admin, "/users?active=false")).body.users.every((u: { isActive: boolean }) => !u.isActive)).toBe(true);
    expect((await get(admin, "/customers?type=organization&status=active")).body.customers.some((c: { id: string }) => c.id === org)).toBe(true);
    expect((await get(admin, "/customers?status=bogus")).status).toBe(400);
    expect((await get(admin, "/races?pageSize=1000")).status).toBe(400);
  });
  it("customer detail shows usage and entitlements", async () => {
    const r = await get(admin, `/customers/${org}`);
    expect(r.status).toBe(200);
    expect(r.body.usage).toMatchObject({ members: 0, races: 0, riders: 0 });
    expect(r.body.values["module.xc"]).toBe(true);
  });
  it("races list hides deleted races unless asked", async () => {
    expect((await get(admin, "/races")).body.races.every((x: { deletedAt: unknown }) => x.deletedAt === null)).toBe(true);
    expect((await get(admin, "/races?deleted=true")).status).toBe(200);
  });
  it("has no write routes besides entitlements", async () => {
    for (const [m, p] of [["patch", `/customers/${org}`], ["delete", `/customers/${org}`], ["patch", `/users/${other.id}`], ["delete", "/races/x"]] as const)
      expect((await api()[m](`/api/v1/admin${p}`).set(auth(admin.token))).status).toBe(404);
  });
});

describe("authorization of every admin route (slice 3)", () => {
  it("every registered route refuses anonymous (401) and non-admin (404) callers", async () => {
    const { adminRouter } = await import("../../src/admin/routes");
    const routes = (adminRouter as unknown as { stack: { route?: { path: string; methods: Record<string, boolean> } }[] }).stack
      .flatMap((l) => (l.route ? Object.keys(l.route.methods).map((m) => ({ m, path: l.route!.path })) : []))
      .filter((r) => r.path !== "/me");
    expect(routes.length).toBeGreaterThanOrEqual(8);
    for (const { m, path } of routes) {
      const url = `/api/v1/admin${path.replace(":id", org)}`;
      expect((await (api() as any)[m](url)).status, `${m} ${url} anonymous`).toBe(401);
      expect((await (api() as any)[m](url).set(auth(other.token)).send({ values: { "module.camera": true } })).status, `${m} ${url} non-admin`).toBe(404);
    }
  });
  it("dashboard and audit work for admins; storage is marked partial", async () => {
    const d = await api().get("/api/v1/admin/dashboard").set(auth(admin.token));
    expect(d.status).toBe(200);
    expect(d.body.storage.partial).toBe(true);
    expect(d.body.modules.find((m: { key: string }) => m.key === "module.camera").customers).toBe(0);
    expect(d.body.modules.find((m: { key: string }) => m.key === "module.xc").customers).toBe(d.body.customers);
    const a = await api().get("/api/v1/admin/audit?action=entitlementsChanged&pageSize=1").set(auth(admin.token));
    expect(a.status).toBe(200);
    expect(a.body.entries.length).toBeLessThanOrEqual(1);
    expect((await api().get("/api/v1/admin/audit?from=bad").set(auth(admin.token))).status).toBe(400);
  });
});

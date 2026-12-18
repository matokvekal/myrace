/** VISION model downloads: only a platform administrator gets a ticket; a ticket serves only the files its manifest lists. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { grantPlatformAdmin } from "../../src/admin/platformAdmin";
import { env } from "../../src/config/env";
import { db } from "../../src/db/pool";
import { signTicket, verifyTicket, VISION_ASSETS_COMPAT } from "../../src/vision/assets";
import { api, auth, newUser, startServer, stopServer, type TestUser } from "./helpers";

let admin: TestUser, other: TestUser, dir: string;
const mutable = env as unknown as { VISION_ENABLED: boolean; VISION_ASSETS_DIR: string };
const ticket = (u?: TestUser) => { const r = api().post("/api/v1/vision/assets/ticket"); return u ? r.set(auth(u.token)) : r; };

beforeAll(async () => {
  await startServer();
  admin = await newUser("AssetAdmin");
  other = await newUser("AssetOther");
  await db.query(`UPDATE user_identities SET "emailVerified" = true WHERE "userId" = $1`, [admin.id]);
  await grantPlatformAdmin(db, admin.email);
  dir = mkdtempSync(path.join(tmpdir(), "vision-assets-"));
  mkdirSync(path.join(dir, "models"));
  writeFileSync(path.join(dir, "models/a.onnx"), "MODEL");
  writeFileSync(path.join(dir, "secret.txt"), "not listed");
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ version: "t1", compat: VISION_ASSETS_COMPAT, files: { "models/a.onnx": "abc" } }));
  mutable.VISION_ASSETS_DIR = dir;
  mutable.VISION_ENABLED = true;
});
afterAll(async () => { mutable.VISION_ENABLED = false; mutable.VISION_ASSETS_DIR = ""; rmSync(dir, { recursive: true, force: true }); await stopServer(); });

describe("VISION assets", () => {
  it("tickets: signed-out 401, ordinary user 404, administrator gets one", async () => {
    expect((await ticket()).status).toBe(401);
    expect((await ticket(other)).status).toBe(404);
    const r = await ticket(admin);
    expect(r.status).toBe(200);
    expect(r.body.version).toBe("t1");
    expect(r.body.base).toMatch(/^\/api\/v1\/vision\/assets\/.+\/$/);
  });
  it("a ticket serves a listed file and nothing else", async () => {
    const base = (await ticket(admin)).body.base as string;
    const ok = await api().get(`${base}models/a.onnx`);
    expect(ok.status).toBe(200);
    expect(ok.headers["cache-control"]).toContain("private");
    expect((await api().get(`${base}secret.txt`)).status).toBe(404);
    expect((await api().get(`${base}manifest.json`)).status).toBe(404);
    expect((await api().get(`${base}..%2Fsecret.txt`)).status).toBe(404);
    expect((await api().get(`${base}models/..%2F..%2Fsecret.txt`)).status).toBe(404);
  });
  it("forged, expired or foreign tickets get 404", async () => {
    const base = (await ticket(admin)).body.base as string;
    expect((await api().get(`${base.slice(0, -2)}x/models/a.onnx`)).status).toBe(404);
    expect((await api().get(`/api/v1/vision/assets/nope/models/a.onnx`)).status).toBe(404);
    const old = signTicket(admin.id, Date.now() - 13 * 3600_000).ticket;
    expect(verifyTicket(old)).toBeNull();
    expect((await api().get(`/api/v1/vision/assets/${old}/models/a.onnx`)).status).toBe(404);
    const foreign = signTicket(other.id).ticket; // signed correctly, but its user is not an administrator
    expect((await api().get(`/api/v1/vision/assets/${foreign}/models/a.onnx`)).status).toBe(404);
  });
  it("a revoked administrator's ticket stops working at once; the master switch and a wrong manifest close it too", async () => {
    const base = (await ticket(admin)).body.base as string;
    mutable.VISION_ENABLED = false;
    expect((await api().get(`${base}models/a.onnx`)).status).toBe(404);
    expect((await ticket(admin)).status).toBe(404);
    mutable.VISION_ENABLED = true;
    writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ version: "t2", compat: VISION_ASSETS_COMPAT + 1, files: { "models/a.onnx": "abc" } }));
    expect((await ticket(admin)).status).toBe(503);
    writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ version: "t1", compat: VISION_ASSETS_COMPAT, files: { "models/a.onnx": "abc" } }));
    expect((await api().get(`${base}models/a.onnx`)).status).toBe(200);
    await db.query(`UPDATE platform_admins SET "revokedAt" = now() WHERE "userId" = $1`, [admin.id]);
    expect((await api().get(`${base}models/a.onnx`)).status).toBe(404);
  });
});

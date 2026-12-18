/**
 * VISION model files (ONNX models, runtime WASM). A separate, versioned release archive unpacked into VISION_ASSETS_DIR:
 * never in Git, never in the web root, so only this route can serve them.
 *
 *   POST /api/v1/vision/assets/ticket   a signed ticket for the signed-in platform administrator (private beta)
 *   GET  /api/v1/vision/assets/:ticket/*  one file, only if listed in manifest.json (allow-list: no path traversal, nothing else)
 *
 * The camera page and its workers fetch files without headers (ONNX Runtime loads its own WASM), so the ticket is in the path.
 * Every download re-checks that the ticket's user is STILL a platform administrator. The master switch VISION_ENABLED
 * turns everything off at once. Regular users and signed-out visitors get 404, as if the route did not exist.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Router } from "express";
import { authed, requireAuth } from "../auth/auth.js";
import { env } from "../config/env.js";
import { db } from "../db/pool.js";
import { ApiError, route } from "../lib/core.js";
import { isPlatformAdmin } from "../admin/platformAdmin.js";

/** Bumped when the camera code and the model files stop being compatible. The archive's manifest must carry the same number. */
export const VISION_ASSETS_COMPAT = 1;
export const TICKET_HOURS = 12;

export interface AssetManifest { version: string; compat: number; files: Record<string, string> }

let cached: { dir: string; mtime: number; manifest: AssetManifest } | null = null;
/** The manifest of the unpacked archive, or null when there is none / it does not fit this application. */
export function loadManifest(dir = env.VISION_ASSETS_DIR): AssetManifest | null {
  if (!dir) return null;
  const file = path.join(dir, "manifest.json");
  if (!existsSync(file)) return null;
  const mtime = statSync(file).mtimeMs;
  if (cached && cached.dir === dir && cached.mtime === mtime) return cached.manifest;
  try {
    const m = JSON.parse(readFileSync(file, "utf8")) as AssetManifest;
    if (m.compat !== VISION_ASSETS_COMPAT || typeof m.version !== "string" || !m.files || typeof m.files !== "object") return null;
    cached = { dir, mtime, manifest: m };
    return m;
  } catch { return null; }
}

const key = () => createHmac("sha256", env.JWT_ACCESS_SECRET).update("commissaire:vision-assets:v1").digest();
const b64 = (b: Buffer) => b.toString("base64url");

export function signTicket(userId: string, nowMs = Date.now()): { ticket: string; expiresAt: number } {
  const expiresAt = nowMs + TICKET_HOURS * 3600_000;
  const body = `${userId}.${expiresAt}`;
  return { ticket: `${b64(Buffer.from(body))}.${b64(createHmac("sha256", key()).update(body).digest())}`, expiresAt };
}

/** The user the ticket was issued to, or null when it is forged or expired. */
export function verifyTicket(ticket: string, nowMs = Date.now()): string | null {
  const [p, sig] = ticket.split(".");
  if (!p || !sig) return null;
  let body: string;
  try { body = Buffer.from(p, "base64url").toString("utf8"); } catch { return null; }
  const want = createHmac("sha256", key()).update(body).digest();
  let got: Buffer;
  try { got = Buffer.from(sig, "base64url"); } catch { return null; }
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const [userId, exp] = body.split(".");
  if (!userId || !(Number(exp) > nowMs)) return null;
  return userId;
}

const notFound = () => new ApiError(404, "not_found", "Not found");

export const visionAssetsRouter = Router();

visionAssetsRouter.post("/ticket", requireAuth, route(async (req, res) => {
  const userId = authed(req).userId;
  if (!env.VISION_ENABLED || !(await isPlatformAdmin(db, userId))) throw notFound();
  const m = loadManifest();
  if (!m) throw new ApiError(503, "vision_assets_unavailable", "The VISION model files are not installed or do not match this version");
  const { ticket, expiresAt } = signTicket(userId);
  res.json({ base: `/api/v1/vision/assets/${ticket}/`, version: m.version, expiresAt });
}));

visionAssetsRouter.get("/:ticket/*rel", async (req, res, next) => {
  try {
    if (!env.VISION_ENABLED) throw notFound();
    const userId = verifyTicket(String(req.params.ticket));
    if (!userId || !(await isPlatformAdmin(db, userId))) throw notFound();
    const m = loadManifest();
    const raw = (req.params as Record<string, unknown>).rel;
    const rel = Array.isArray(raw) ? raw.join("/") : String(raw ?? "");
    if (!m || !Object.prototype.hasOwnProperty.call(m.files, rel)) throw notFound();
    const root = path.resolve(env.VISION_ASSETS_DIR);
    const file = path.resolve(root, rel);
    if (!file.startsWith(root + path.sep)) throw notFound();
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("ETag", `"${m.files[rel]}"`);
    res.sendFile(file, { dotfiles: "deny" }, (err) => { if (err && !res.headersSent) next(notFound()); });
  } catch (e) { next(e); }
});

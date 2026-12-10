/**
 * Studio files. Stored under STUDIO_MEDIA_DIR with random names. A file is served only while a
 * PUBLISHED item uses it, or through a short-lived signed URL (Studio preview): drafts and
 * withdrawn rider photos are never public.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { env } from "../config/env.js";
import type { Db } from "../db/pool.js";
import { ApiError } from "../lib/core.js";

export const MEDIA_FILE = /^[A-Za-z0-9_-]{24}\.(png|jpg|webp|mp4)$/;
export const mediaPath = (file: string) => join(resolve(env.STUDIO_MEDIA_DIR), file);

export type MediaType = "png" | "jpg" | "webp" | "mp4";

/** The real type of the bytes (never the name or the header), or null. */
export function sniff(b: Buffer): MediaType | null {
  if (b.length < 12) return null;
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "webp";
  if (b.toString("latin1", 4, 8) === "ftyp") return "mp4";
  return null;
}

/** Camera metadata can hold a location. The app re-encodes images, which removes it; anything else is refused. */
export function hasImageMetadata(b: Buffer, type: MediaType): boolean {
  if (type === "jpg") return b.includes(Buffer.from("Exif\0\0", "latin1"));
  if (type === "png") return b.includes(Buffer.from("eXIf", "latin1"));
  if (type === "webp") return b.includes(Buffer.from("EXIF", "latin1"));
  return false;
}

export function checkUpload(body: unknown, kind: "image" | "video", maxBytes: number): { bytes: Buffer; type: MediaType } {
  if (!Buffer.isBuffer(body) || body.length === 0) throw new ApiError(400, "invalid", "No file received");
  if (body.length > maxBytes) throw new ApiError(413, "too_large", `The file is too large (limit ${(maxBytes / 1_000_000).toFixed(1)} MB)`);
  const type = sniff(body);
  const ok = type && (kind === "video" ? type === "mp4" : type !== "mp4");
  if (!ok) throw new ApiError(415, "wrong_type", kind === "video" ? "Use an MP4 video" : "Use a PNG, JPEG or WebP image");
  if (hasImageMetadata(body, type)) throw new ApiError(400, "has_metadata", "The image still carries camera metadata (it may include a location)");
  return { bytes: body, type };
}

export async function storeFile(bytes: Buffer, type: MediaType): Promise<string> {
  const file = `${randomBytes(18).toString("base64url")}.${type}`;
  await mkdir(resolve(env.STUDIO_MEDIA_DIR), { recursive: true });
  await writeFile(mediaPath(file), bytes, { flag: "wx" });
  return file;
}

const USED = `SELECT 1 FROM studio_ads WHERE file = $1 OR published->>'file' = $1
  UNION ALL SELECT 1 FROM rider_profiles WHERE photo = $1 OR published->>'file' = $1 LIMIT 1`;
export const publishedUses = async (d: Db, file: string) =>
  !!(await d.one(`SELECT 1 FROM studio_ads WHERE published->>'file' = $1 UNION ALL SELECT 1 FROM rider_profiles WHERE published->>'file' = $1 LIMIT 1`, [file]));

/** Deletes files nothing refers to any more. Call AFTER the change is committed. */
export async function dropUnused(d: Db, ...files: (string | null | undefined)[]): Promise<void> {
  for (const f of new Set(files)) {
    if (!f || !MEDIA_FILE.test(f) || (await d.one(USED, [f]))) continue;
    await unlink(mediaPath(f)).catch(() => undefined);
  }
}

const key = () => createHmac("sha256", env.SHARE_LINK_SECRET || env.JWT_ACCESS_SECRET).update("commissaire:studio:v1").digest();
const sign = (text: string) => createHmac("sha256", key()).update(text).digest("base64url").slice(0, 27);
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const mediaUrl = (file: string) => `/api/v1/media/${file}`;
const PREVIEW_MS = 60 * 60 * 1000;
export const previewUrl = (file: string, now = Date.now()) => {
  const e = now + PREVIEW_MS;
  return `${mediaUrl(file)}?e=${e}&s=${sign(`media:${file}:${e}`)}`;
};
export const previewAllowed = (file: string, e: unknown, s: unknown, now = Date.now()) =>
  typeof e === "string" && typeof s === "string" && Number(e) > now && same(s, sign(`media:${file}:${Number(e)}`));

/** The venue screen key of a race: only a screen opened with it may report playback totals. */
export const screenKey = (raceUuid: string) => sign(`screen:${raceUuid.toLowerCase()}`);
export const screenKeyValid = (raceUuid: string, given: string) => same(given, screenKey(raceUuid));

/**
 * TV Connect (/api/v1/tv): a TV shows a code/QR, someone with a phone connects it to a
 * PUBLISHED race, and the TV opens the existing public TV view. No account anywhere: only what
 * is already public can be shown, and pairing grants nothing. Off unless TV_CONNECT_ENABLED.
 * The destination is always built here: no URL is ever accepted from a client.
 */
import { Router, type Response } from "express";
import rateLimit from "express-rate-limit";
import QRCode from "qrcode";
import { z } from "zod";
import { env } from "../config/env.js";
import { db } from "../db/pool.js";
import { ApiError, logger, route } from "../lib/core.js";
import { shareTokenFor } from "../public/shareToken.js";
import { TvStore, type TvSink } from "./store.js";

export const tvStore = new TvStore({ maxSessions: env.TV_MAX_SESSIONS, maxPerIp: env.TV_MAX_PER_IP });

export const tvRouter = Router();

const limited = (windowMs: number, limit: number, extra: Parameters<typeof rateLimit>[0] = {}) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: { code: "rate_limited", message: "Too many requests. Wait a little and try again." } }),
    ...extra,
  });

// Several TVs and phones may share one venue address: the limits leave room for that.
const createLimit = limited(60_000, env.TV_CREATE_RATE_LIMIT);
const readLimit = limited(60_000, env.TV_CREATE_RATE_LIMIT * 20);
// Only FAILED pairing attempts count, so connecting many TVs is free but guessing codes is not.
const pairLimit = limited(10 * 60_000, 20, { skipSuccessfulRequests: true });

tvRouter.get("/config", (_req, res) => res.json({ enabled: env.TV_CONNECT_ENABLED }));

tvRouter.use((_req, _res, next) => next(env.TV_CONNECT_ENABLED ? undefined : new ApiError(404, "tv_disabled", "TV Connect is not available")));

tvRouter.post("/sessions", createLimit, route(async (req, res) => {
  const s = tvStore.create(req.ip ?? "");
  if (s === "capacity") throw new ApiError(503, "tv_capacity", "Too many TVs are waiting right now. Try again in two minutes.");
  if (s === "per_ip") throw new ApiError(429, "tv_too_many", "Too many TVs are waiting on this network. Try again in two minutes.");
  // The QR opens the app (phone camera); it carries a single-use pairing token, no sign-in.
  const qr = await QRCode.toDataURL(`${env.APP_URL.replace(/\/$/, "")}/tv/pair?t=${s.qrToken}`, { margin: 2, width: 360, errorCorrectionLevel: "M" });
  res.status(201).json({ token: s.token, qr, ...tvStore.view(s) });
}));

// Memory only: polling never queries the database. Unknown (also after a restart) = EXPIRED.
tvRouter.get("/sessions/:token/status", readLimit, (req, res) => {
  const s = tvStore.get(String(req.params.token));
  res.json(s ? tvStore.view(s) : { status: "EXPIRED" });
});

function sseSink(res: Response): TvSink {
  return {
    send: (event, data) => void res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
    ping: () => void res.write(": ping\n\n"),
    close: () => void res.end(),
  };
}

tvRouter.get("/sessions/:token/events", readLimit, (req, res) => {
  res.status(200).set({ "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" });
  res.flushHeaders();
  res.write("retry: 3000\n\n");
  const sink = sseSink(res);
  const detach = tvStore.attach(String(req.params.token), sink);
  if (!detach) {
    sink.send("expired", { status: "EXPIRED" });
    return sink.close();
  }
  res.on("close", detach);
});

const pairBody = z
  .strictObject({ raceId: z.uuid(), code: z.string().regex(/^\d{6}$/).optional(), qr: z.string().min(16).max(100).optional() })
  .refine((b) => !b.code !== !b.qr, "Send the TV code or the QR token");

tvRouter.post("/pair", pairLimit, route(async (req, res) => {
  const body = pairBody.parse(req.body);
  const raceUuid = body.raceId.toLowerCase();
  // Public races only, the same test as the guest API; unknown and private answer alike.
  const published = await db.one(`SELECT 1 FROM races WHERE uuid = $1 AND "publishedAt" IS NOT NULL AND "deletedAt" IS NULL`, [raceUuid]);
  if (!published) throw new ApiError(404, "race_not_public", "This race is not published, so it can't be shown on a TV.");
  // connected=1: the TV view goes quiet when no race is active (share/SharePage).
  const result = tvStore.claim(body.code ? { code: body.code } : { qr: body.qr! }, `/share/${shareTokenFor(raceUuid)}?view=tv&connected=1`);
  if (result === "invalid") throw new ApiError(404, "tv_code_invalid", "This code is not valid or has expired. Use the code shown on the TV now.");
  if (result === "used") throw new ApiError(409, "tv_already_paired", "This TV is already connected.");
  logger.info({ raceUuid }, "tv connected");
  res.json({ ok: true });
}));

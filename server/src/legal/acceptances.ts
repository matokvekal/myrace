/**
 * Legal acceptance records (024). Everything here is inert unless LEGAL_ACCEPTANCE_ENABLED:
 * the documents must be approved by the owner before anyone is asked to accept them.
 *
 *   GET  /legal/config       (no account)  { enabled, versions }
 *   GET  /legal/status       (signed in)   { enabled, required: ["terms", …] }  still to accept
 *   POST /legal/acceptances  (signed in)   { document, version, context, language }
 */
import { Router } from "express";
import { z } from "zod";
import { ACCOUNT_DOCUMENTS, LEGAL_VERSIONS, type LegalDocument } from "../../../src/shared/legal/versions.js";
import { authed, requireAuth } from "../auth/auth.js";
import { env } from "../config/env.js";
import { db } from "../db/pool.js";
import { ApiError, route } from "../lib/core.js";

type Db = Pick<typeof db, "query">;

export interface Acceptance {
  userId: string;
  document: LegalDocument;
  context: "registration" | "renewal" | "publication" | "activation";
  language: "en" | "he";
  raceUuid?: string | null;
}

/** Records the CURRENT version with the server's time. */
export async function recordAcceptance(d: Db, a: Acceptance): Promise<void> {
  await d.query(
    `INSERT INTO legal_acceptances ("userId", document, version, context, language, "raceUuid") VALUES ($1, $2, $3, $4, $5, $6)`,
    [a.userId, a.document, LEGAL_VERSIONS[a.document], a.context, a.language, a.raceUuid ?? null],
  );
}

export const legalRouter = Router();

legalRouter.get("/config", (_req, res) => {
  res.json({ enabled: env.LEGAL_ACCEPTANCE_ENABLED, versions: LEGAL_VERSIONS });
});

legalRouter.get("/status", requireAuth, route(async (req, res) => {
  if (!env.LEGAL_ACCEPTANCE_ENABLED) return res.json({ enabled: false, required: [] });
  const rows = await db.query<{ document: string; version: string }>(
    `SELECT DISTINCT document, version FROM legal_acceptances WHERE "userId" = $1`,
    [authed(req).userId],
  );
  const done = new Set(rows.map((r) => `${r.document}@${r.version}`));
  res.json({ enabled: true, required: ACCOUNT_DOCUMENTS.filter((d) => !done.has(`${d}@${LEGAL_VERSIONS[d]}`)) });
}));

const body = z.object({
  // "publication" is recorded only by the publish request itself (races/routes.ts).
  document: z.enum(["terms", "privacy", "experimental"]),
  version: z.string().max(40),
  context: z.enum(["registration", "renewal", "activation"]),
  language: z.enum(["en", "he"]).default("en"),
});

legalRouter.post("/acceptances", requireAuth, route(async (req, res) => {
  if (!env.LEGAL_ACCEPTANCE_ENABLED) throw new ApiError(404, "not_found", "Not found");
  const b = body.parse(req.body);
  if (b.version !== LEGAL_VERSIONS[b.document]) {
    throw new ApiError(409, "stale_version", "This document has changed. Reload the app and read the new version.");
  }
  await recordAcceptance(db, { userId: authed(req).userId, document: b.document, context: b.context, language: b.language });
  res.json({ ok: true });
}));

import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { ZodError } from "zod";
import { accountInvitationsRouter, myAccountInvitationsRouter } from "./accounts/invitations.js";
import { accountsRouter, organizationsRouter } from "./accounts/routes.js";
import { authRouter, meRouter } from "./auth/auth.js";
import { env } from "./config/env.js";
import { db } from "./db/pool.js";
import { directoryRouter } from "./directory/routes.js";
import { ApiError, logger } from "./lib/core.js";
import { invitationsRouter, membersRouter, myInvitationsRouter } from "./members/routes.js";
import { legalRouter } from "./legal/acceptances.js";
import { judgeDirectoryRouter, judgesRouter } from "./members/judges.js";
import { preferencesRouter } from "./preferences/routes.js";
import { publicRouter } from "./public/routes.js";
import { racesRouter } from "./races/routes.js";
import { resultsRouter, signingKeyStatus } from "./results/routes.js";
import { reportsRouter } from "./races/reports.js";
import { trialLinksRouter, trialRouter } from "./races/trialAccess.js";
import { mediaRouter, screenRouter, studioRouter } from "./studio/routes.js";
import { adminRouter } from "./admin/routes.js";
import { visionRouter } from "./vision/routes.js";
import { visionAssetsRouter } from "./vision/assets.js";
import { tvRouter } from "./tv/routes.js";
import { collectRaceRouter, collectRouter } from "./collect/routes.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS.length ? env.CORS_ORIGINS : true, credentials: true }));
  app.use(express.json({ limit: "10mb" })); // a published start list with course maps
  // A TV session token and a VISION model ticket are in their URLs: keep it out of the logs.
  const hideTvToken = (r: { url?: string }) => {
    if (r.url) r.url = r.url.replace(/(\/tv\/sessions\/)[^/?]+/, "$1-").replace(/(\/vision\/assets\/)[^/?]+/, "$1-").replace(/(\/collect\/export\/)[^/?]+/, "$1-");
    return r;
  };
  app.use(pinoHttp({ logger, autoLogging: env.NODE_ENV !== "test", serializers: { req: hideTvToken } }));
  // Account data must never be cached (browser, service worker, proxy): an answer
  // for one account's token must not be replayed to another on the same device.
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.vary("Authorization");
    next();
  });

  app.get("/api/v1/health", async (_req, res) => {
    await db.one("SELECT 1");
    // release: the deployed commit (PM2 sets it from the release's REVISION); deployments check it.
    res.json({
      ok: true,
      time: Date.now(),
      release: process.env.COMMISSAIRE_RELEASE ?? "dev",
      environment: env.DEPLOYMENT_ENV,
      // Finish Race can sign official results ("ok"); deploy checks read this. No key material.
      resultsSigning: signingKeyStatus(),
    });
  });
  // Clock alignment over HTTP (AD-9); the socket has a "time" event too.
  app.get("/api/v1/time", (_req, res) => res.json({ now: Date.now() }));

  app.use("/api/v1/auth", authRouter);
  // Legal acceptance records (024): inert unless LEGAL_ACCEPTANCE_ENABLED.
  app.use("/api/v1/legal", legalRouter);
  // Broadcast Studio (018): management (signed in), media files, venue screen playback totals.
  app.use("/api/v1/admin", adminRouter); // platform admins only (023)
  app.use("/api/v1/studio", studioRouter);
  app.use("/api/v1/media", mediaRouter);
  app.use("/api/v1/screen", screenRouter);
  // Guests: read-only, one race per share link, no account (public/routes.ts).
  app.use("/api/v1/public", publicRouter);
  // TV Connect (off unless TV_CONNECT_ENABLED): pairing sessions for smart TVs.
  app.use("/api/v1/tv", tvRouter);
  app.use("/api/v1/me/invitations", myInvitationsRouter);
  app.use("/api/v1/me/judges", judgeDirectoryRouter);
  app.use("/api/v1/me/account-invitations", myAccountInvitationsRouter);
  app.use("/api/v1/me", directoryRouter);
  app.use("/api/v1/me", preferencesRouter);
  app.use("/api/v1/me", meRouter);
  app.use("/api/v1/invitations", invitationsRouter);
  // Accounts & organizations (0.2 Phase 2). Org membership grants no race access.
  app.use("/api/v1/accounts", accountsRouter);
  app.use("/api/v1/organizations", organizationsRouter);
  app.use("/api/v1/account-invitations", accountInvitationsRouter);
  // Quick Trial Access (014): open a trial link without an account; owners manage links per race.
  app.use("/api/v1/trial", trialRouter);
  app.use("/api/v1/vision/assets", visionAssetsRouter); // VISION model files: ticket-gated, platform administrator only
  app.use("/api/v1/races/:raceUuid/vision", visionRouter); // VISION beta: off unless the master switch and the customer entitlement are on
  // VISION COLLECT (private training-data collection): off unless VISION_COLLECT_ENABLED; owner account only.
  app.use("/api/v1/collect", collectRouter);
  app.use("/api/v1/races/:raceUuid/collect", collectRaceRouter);
  app.use("/api/v1/races/:raceUuid", trialLinksRouter);
  app.use("/api/v1/races/:raceUuid", membersRouter);
  app.use("/api/v1/races/:raceUuid", judgesRouter);
  app.use("/api/v1/races/:raceUuid", resultsRouter);
  app.use("/api/v1/races/:raceUuid", reportsRouter);
  app.use("/api/v1/races", racesRouter);

  app.use((_req, res) => res.status(404).json({ error: { code: "not_found", message: "Not found" } }));

  // Error shape: { error: { code, message } } (Architecture conventions).
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      return res.status(400).json({ error: { code: "invalid", message: err.issues[0]?.message ?? "Invalid request", details: err.issues.slice(0, 5) } });
    }
    if (err instanceof ApiError) return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    const status = (err as { status?: number })?.status;
    if (typeof status === "number" && status >= 400 && status < 500) {
      return res.status(status).json({ error: { code: "invalid", message: (err as Error).message } });
    }
    logger.error({ err, path: req.path }, "unhandled error");
    res.status(500).json({ error: { code: "internal", message: "Something went wrong" } });
  });
  return app;
}

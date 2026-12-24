import { createServer } from "node:http";
import { createApp } from "./app.js";
import { checkStorage, sweepExpired } from "./collect/storage.js";
import { env } from "./config/env.js";
import { closePool, db, pool } from "./db/pool.js";
import { checkSchema } from "./db/migrate.js";
import { logger } from "./lib/core.js";
import { attachRealtime, closeRealtime } from "./realtime/socket.js";
import { signingKeyStatus } from "./results/routes.js";

const stop = async (msg: string, details: object) => {
  logger.fatal(details, msg);
  await closePool().catch(() => {});
  process.exit(1);
};

// Cloud PostgreSQL only. The API never migrates or creates anything: the schema is
// migrated by hand (server/sql), and the API refuses to start until every file is
// applied and every required table exists. There is no fallback database.
try {
  if (env.DEPLOYMENT_ENV === "test") {
    const identity = await db.one<{ database: string; role: string }>(
      "SELECT current_database() AS database, current_user AS role",
    );
    if (identity?.database !== "commissire_test" || identity.role !== "commissaire_test_app") {
      await stop("TEST backend connected to an unexpected PostgreSQL identity", {
        database: identity?.database,
        role: identity?.role,
      });
    }
  }
  const schema = await checkSchema(pool);
  if (schema.missingMigrations.length) {
    await stop(`database is missing migrations — run them by hand, in order: ${schema.missingMigrations.join(", ")}`, { missing: schema.missingMigrations });
  }
  if (schema.missingTables.length) {
    await stop(`database is missing tables although their migrations are recorded: ${schema.missingTables.join(", ")}`, { missingTables: schema.missingTables });
  }
  if (schema.foreignKeys > 0) logger.warn({ foreignKeys: schema.foreignKeys }, "database has foreign keys; policy is none (run 006)");
  logger.info("database schema check passed");
  // Official results signing (Finish Race). A malformed key would only fail when the
  // owner finishes a race, so refuse to start; a missing one is shouted at start-up.
  const signing = signingKeyStatus();
  if (signing === "invalid") await stop("RESULTS_SIGNING_KEY is not a valid Ed25519 private key (PEM, \\n-escaped) — Finish Race could not sign results", {});
  if (signing === "missing" && env.NODE_ENV === "production") {
    logger.error("RESULTS_SIGNING_KEY is not set: Finish Race will fail with 503 signing_key_missing (generate one: openssl genpkey -algorithm ed25519)");
  }
  if (env.NODE_ENV === "production" && env.MAIL_TRANSPORT === "log") {
    logger.error("MAIL_TRANSPORT=log in production: sign-in and password-reset codes cannot be emailed (set MAIL_TRANSPORT=smtp and SMTP_URL)");
  }
} catch (err) {
  // pg errors carry no connection string; log only the message and code.
  const e = err as { message?: string; code?: string };
  await stop(`cannot use the database: ${e.message ?? "unknown error"}`, { code: e.code });
}

const http = createServer(createApp());
attachRealtime(http);
http.listen(env.PORT, env.HOST, () => logger.info({ port: env.PORT, host: env.HOST ?? "all interfaces" }, "Commissaire server listening"));

// VISION COLLECT: say at once if pictures could not be kept. The rest of the API runs either way.
if (env.VISION_COLLECT_ENABLED) {
  void checkStorage().then((problem) => (problem ? logger.error({ dir: env.VISION_COLLECT_DIR }, problem) : logger.info({ dir: env.VISION_COLLECT_DIR }, "vision dataset storage ready")));
}

// VISION COLLECT retention: datasets older than VISION_COLLECT_RETENTION_DAYS are deleted (does nothing when the module is off).
const retention = () => sweepExpired().then((gone) => gone.length && logger.info({ races: gone }, "expired vision datasets deleted"), (err) => logger.warn({ err }, "dataset retention failed"));
void retention();
setInterval(retention, 24 * 3600_000).unref();

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, "shutting down");
  http.close();
  await closeRealtime();
  await closePool();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

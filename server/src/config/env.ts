import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { serverRoot } from "../lib/paths.js";
import { isSafeTestDatabase, isTestDatabase } from "./testDatabase.js";
export { isSafeTestDatabase, isTestDatabase };

/** The database URL in server/.env beats an inherited one: a shell's DATABASE_URL may be El Niño's. */
const DB_KEYS = ["DATABASE_URL", "COMMISSAIRE_DATABASE_URL"];

/**
 * server/.env, next to server/package.json: the same file from src/config/env.ts
 * (tsx) and from the dist/server.js bundle. In a deployed release it is a
 * symlink to the shared .env outside the release (server/deploy/deploy-gate.sh).
 */
export const envFilePath = (from: string = import.meta.url): string => join(serverRoot(from), ".env");

/**
 * Loads server/.env into process.env (values already set win, except the
 * database URL). No dependency needed. Tests set COMMISSAIRE_SKIP_DOTENV=1.
 */
function loadDotEnv(path = envFilePath()) {
  if (process.env.COMMISSAIRE_SKIP_DOTENV === "1" || !existsSync(path)) return;
  const fromFile: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || line.trimStart().startsWith("#")) continue;
    fromFile[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  const fileHasDb = DB_KEYS.some((k) => fromFile[k]);
  for (const [k, v] of Object.entries(fromFile)) if (process.env[k] === undefined) process.env[k] = v;
  if (fileHasDb) for (const k of DB_KEYS) {
    if (fromFile[k]) process.env[k] = fromFile[k];
    else delete process.env[k];
  }
}
loadDotEnv();

const isLoopbackDb = (url: string): boolean => {
  try {
    return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(new URL(url).hostname);
  } catch {
    return false;
  }
};

const bool = z
  .string()
  .optional()
  .transform((v) => v === "true" || v === "1");
const list = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DEPLOYMENT_ENV: z.enum(["development", "test", "production"]).optional(),
  PORT: z.coerce.number().int().positive().default(4000),
  // Interface to listen on. Production behind Nginx: 127.0.0.1, so only the proxy reaches the API.
  // Unset: every interface (local development).
  HOST: z.string().optional().transform((v) => v || undefined),
  // DATABASE_URL is primary; COMMISSAIRE_DATABASE_URL is the older name, still read (see parse()).
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  // TLS to a non-local database is always verified (src/db/tls.ts). For a private or
  // self-signed server certificate, give the CA (or that certificate) to trust, as PEM
  // text ("\n" escapes allowed) or a file path, and the certificate's name when the URL
  // host differs from it (e.g. an IP address).
  DATABASE_CA_CERT: z.string().optional(),
  DATABASE_CA_CERT_FILE: z.string().optional(),
  DATABASE_TLS_SERVERNAME: z.string().optional(),
  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  ACCESS_TOKEN_TTL: z.string().default("15m"),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().positive().default(30),
  CORS_ORIGINS: list,
  APP_URL: z.string().url().default("http://localhost:3000"),
  GOOGLE_CLIENT_IDS: list,
  MAIL_TRANSPORT: z.enum(["log", "smtp"]).default("log"),
  SMTP_URL: z.string().optional().default(""),
  MAIL_FROM: z.string().default("Commissaire <no-reply@commissaire.us>"),
  SMS_ENABLED: bool,
  SMS_PROVIDER: z.enum(["log"]).default("log"),
  RESULTS_SIGNING_KEY: z.string().optional().default(""),
  // Signs race share links (/share/<token>). Unset: derived from JWT_ACCESS_SECRET, so
  // links stay stable without new configuration. Changing it invalidates every link.
  SHARE_LINK_SECRET: z.string().optional().default(""),
  // Quick Trial Access (014): race owners create links that let a new judge try the race
  // without registering. Off = no links are created or opened, and every trial session stops.
  TRIAL_ACCESS_ENABLED: bool,
  // Who may create trial links (verified account email, lowercase, comma-separated) — only
  // for races they own. Default: the platform owner's account only.
  TRIAL_LINK_ISSUERS: z
    .string()
    .optional()
    .transform((v) => (v ?? "mictavim@gmail.com").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)),
  RESULTS_SIGNING_KEY_ID: z.string().default("dev"),
  // Broadcast Studio (018): off = no Studio API, no media, no content on any screen.
  BROADCAST_STUDIO_ENABLED: bool,
  // Where uploaded files live: outside the release folder and the web root, and backed up.
  STUDIO_MEDIA_DIR: z.string().optional().default(""),
  STUDIO_QUOTA_MB: z.coerce.number().int().positive().default(200),
  // Legal acceptance (024): off until the owner approves the documents. On = users are asked to
  // accept the current Terms and Privacy Policy, and publishing a race needs the organizer's confirmation.
  LEGAL_ACCEPTANCE_ENABLED: bool,
  // VISION (camera beta): master switch. Off = the feature does not exist for anyone, whatever the customer's entitlement.
  VISION_ENABLED: bool,
  // VISION model files: a separate release archive, never in Git or the web root. Empty = no model downloads.
  VISION_ASSETS_DIR: z.string().optional().default(""),
  // VISION COLLECT (training pictures of judged crossings): its own switch, default off. Pictures are private files in
  // VISION_COLLECT_DIR (outside the release folder and the web root), never in the database.
  VISION_COLLECT_ENABLED: bool,
  VISION_COLLECT_DIR: z.string().optional().default(""),
  // Verified Google accounts that may collect (they must also be platform administrators).
  VISION_COLLECT_USERS: z
    .string()
    .optional()
    .transform((v) => (v ?? "mictavim@gmail.com").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)),
  VISION_COLLECT_MAX_CAMERAS: z.coerce.number().int().positive().default(4),
  VISION_COLLECT_RETENTION_DAYS: z.coerce.number().int().min(0).default(365),
  VISION_COLLECT_QUOTA_MB: z.coerce.number().int().positive().default(20000),
  VISION_COLLECT_MIN_FREE_MB: z.coerce.number().int().min(0).default(2048),
  // TV Connect: pair a smart TV with a published race (in-memory sessions, one API process).
  TV_CONNECT_ENABLED: bool,
  TV_MAX_SESSIONS: z.coerce.number().int().positive().default(1000),
  // Waiting TVs and new sessions per minute allowed from one address (a venue shares one).
  TV_MAX_PER_IP: z.coerce.number().int().positive().default(20),
  TV_CREATE_RATE_LIMIT: z.coerce.number().int().positive().default(30),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export type Env = z.infer<typeof schema>;

export function parseEnv(vars: NodeJS.ProcessEnv = process.env): Env {
  const source = { ...vars, DATABASE_URL: vars.DATABASE_URL || vars.COMMISSAIRE_DATABASE_URL };
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid server configuration — ${problems}`);
  }
  const env = result.data;
  const deploymentEnv = env.DEPLOYMENT_ENV ?? (env.NODE_ENV === "test" ? "development" : env.NODE_ENV);
  if (env.NODE_ENV === "production" && env.MAIL_TRANSPORT === "smtp" && !env.SMTP_URL) {
    throw new Error("Invalid server configuration — SMTP_URL is required when MAIL_TRANSPORT=smtp");
  }
  if (env.BROADCAST_STUDIO_ENABLED && !env.STUDIO_MEDIA_DIR) {
    throw new Error("Invalid server configuration — STUDIO_MEDIA_DIR is required when BROADCAST_STUDIO_ENABLED is on");
  }
  if (env.VISION_COLLECT_ENABLED && !env.VISION_COLLECT_DIR) {
    throw new Error("Invalid server configuration — VISION_COLLECT_DIR is required when VISION_COLLECT_ENABLED is on");
  }
  // Cloud PostgreSQL only: local development connects to the cloud database (verified TLS).
  // Only production may use loopback, because there the API and PostgreSQL share one server.
  if (env.NODE_ENV === "development" && isLoopbackDb(env.DATABASE_URL)) {
    throw new Error("Invalid server configuration — DATABASE_URL points to a local database; Commissaire uses the cloud PostgreSQL database only (see docs/server/database.md)");
  }
  // Tests never touch production data: they never read server/.env (it holds the production
  // URL) and run only against a dedicated test database — its name must end in "_test"
  // (e.g. commissaire_test on the cloud server), so the production database can't be hit.
  if (env.NODE_ENV === "test") {
    if (vars.COMMISSAIRE_SKIP_DOTENV !== "1") {
      throw new Error("Invalid server configuration — tests must not read server/.env (run them with vitest)");
    }
    if (!isSafeTestDatabase(env.DATABASE_URL, vars.TEST_DATABASE_ALLOW_REMOTE === "1")) {
      throw new Error("Invalid server configuration — tests run only against a dedicated test database (name ending in _test, on this machine unless TEST_DATABASE_ALLOW_REMOTE=1)");
    }
  }
  if (deploymentEnv === "test") {
    let database: URL;
    try {
      database = new URL(env.DATABASE_URL);
    } catch {
      throw new Error("Invalid TEST deployment — DATABASE_URL must identify commissire_test on 127.0.0.1 as commissaire_test_app");
    }
    if (
      env.NODE_ENV !== "production" ||
      database.hostname !== "127.0.0.1" ||
      decodeURIComponent(database.pathname.replace(/^\//, "")) !== "commissire_test" ||
      decodeURIComponent(database.username) !== "commissaire_test_app" ||
      env.HOST !== "127.0.0.1" ||
      env.PORT !== 5100 ||
      env.APP_URL !== "https://test.commissaire.us" ||
      env.CORS_ORIGINS.length !== 1 ||
      env.CORS_ORIGINS[0] !== "https://test.commissaire.us" ||
      env.MAIL_TRANSPORT !== "log" ||
      env.SMS_ENABLED ||
      env.TRIAL_ACCESS_ENABLED
    ) {
      throw new Error("Invalid TEST deployment — require the dedicated loopback database, role, port 5100, TEST origin and disabled external messaging");
    }
  }
  return { ...env, DEPLOYMENT_ENV: deploymentEnv };
}

export const env: Env = parseEnv();

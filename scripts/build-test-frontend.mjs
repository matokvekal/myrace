#!/usr/bin/env node
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const emptyEnvDir = mkdtempSync(join(tmpdir(), "commissaire-test-env-"));
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (key.startsWith("VITE_")) delete env[key];
}
Object.assign(env, {
  VITE_SERVER_URL: "/",
  VITE_DEPLOYMENT_ENV: "test",
  VITE_SUPABASE_URL: "",
  VITE_SUPABASE_ANON_KEY: "",
  VITE_FIREBASE_API_KEY: "",
  VITE_FIREBASE_AUTH_DOMAIN: "",
  VITE_FIREBASE_PROJECT_ID: "",
  VITE_FIREBASE_STORAGE_BUCKET: "",
  VITE_FIREBASE_MESSAGING_SENDER_ID: "",
  VITE_FIREBASE_APP_ID: "",
  VITE_FIREBASE_MEASUREMENT_ID: "",
  VITE_GOOGLE_CLIENT_ID: "",
  VITE_API_URL: "",
});

function run(args, extraEnv = env) {
  const result = spawnSync(process.execPath, args, { cwd: root, env: extraEnv, stdio: "inherit", windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

try {
  run(["node_modules/typescript/bin/tsc", "--noEmit"]);
  run([
    "node_modules/vite/bin/vite.js",
    "build",
    "--mode",
    "test",
    "--envDir",
    emptyEnvDir,
    "--outDir",
    "dist-test",
    "--emptyOutDir",
  ]);
  run(["scripts/verify-dist.mjs"], { ...env, VERIFY_DIST_DIR: "dist-test" });
  const html = readFileSync(join(root, "dist-test", "index.html"), "utf8");
  if (!html.includes('name="commissaire-environment" content="test"')) {
    throw new Error("TEST frontend build is missing its TEST environment marker");
  }
  console.log("TEST frontend built in dist-test/ with external service configuration disabled.");
} finally {
  rmSync(emptyEnvDir, { recursive: true, force: true });
}

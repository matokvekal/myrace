/**
 * node dist/admin/bootstrap-cli.js <email> [<email>…]
 * Grants platform admin to EXISTING users with a verified email. Run on the server only;
 * there is deliberately no API for this (no privilege escalation through the app).
 */
import { closePool, db } from "../db/pool.js";
import { grantPlatformAdmin } from "./platformAdmin.js";

const emails = process.argv.slice(2).filter((a) => a.includes("@"));
if (!emails.length) {
  console.error("Usage: bootstrap-cli <email> [<email>…]");
  process.exitCode = 1;
} else {
  for (const e of emails) console.log(`${e}: ${(await grantPlatformAdmin(db, e)) ? "granted" : "skipped (no active user with a verified email)"}`);
}
await closePool();

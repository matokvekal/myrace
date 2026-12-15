-- 023 — Platform administration (docs/admin-management.md).
--
--   platform_admins        Who may use /api/v1/admin. Keyed by users.id, never by email.
--                          Granted ONLY from the command line (admin/bootstrap-cli) for an
--                          existing user with a verified email; the API cannot grant or revoke.
--   account_entitlements   Per-customer overrides of the catalog in src/shared/entitlements.ts.
--                          No row = the catalog default, so existing customers are unchanged.
--
-- Additive only, no foreign keys (policy 006). Safe to re-run.

CREATE TABLE IF NOT EXISTS platform_admins (
  "userId"    uuid PRIMARY KEY,
  "grantedBy" uuid,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "revokedAt" timestamptz
);

CREATE TABLE IF NOT EXISTS account_entitlements (
  "accountId" uuid NOT NULL,
  key         text NOT NULL,
  value       jsonb NOT NULL,
  "updatedBy" uuid NOT NULL,
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("accountId", key)
);

INSERT INTO schema_migrations (version) VALUES ('023-platform-admin-entitlements') ON CONFLICT (version) DO NOTHING;

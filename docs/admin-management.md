# Platform administration (rc.42)

Route `/admin` (web) and `/api/v1/admin/*` (API). Platform admins only: everyone else gets 404, signed out gets 401.
One guard covers every route after `/admin/me`, so a new route is protected by default. Read-only except entitlements.

- **Tables (migration 023, additive, no foreign keys):** `platform_admins` (by `users.id`, never email), `account_entitlements`.
- **Catalog:** `src/shared/entitlements.ts`. No stored row = catalog default. XC, TV Connect, image upload default ON (existing
  customers unchanged); Relay and Camera default OFF. Global env flags (`TV_CONNECT_ENABLED`) stay master switches.
- **Not enforced yet:** limits (races, riders, storage), image retention, suspension. They are recorded and shown only.
- **Storage** on the dashboard counts Studio ad files only (partial).
- **Audit:** every entitlement change is in `audit_logs` (`entitlementsChanged`, with `from`/`to` per key, actor = admin id).

## Bootstrap the first platform admin (server only, no API)

The user must already exist, be active and have a verified email. Run on the Linux server, from the active release:

    cd <release>/server && node dist/admin/bootstrap-cli.js admin@example.com [other@example.com]

Prints `granted` or `skipped`. It never creates users and never touches other rows; grants are audited (`platformAdminGranted`).
Revoke in SQL: `UPDATE platform_admins SET "revokedAt" = now() WHERE "userId" = '<id>';`

## Deployment prerequisite (rc.42 is an API + web release)

1. Apply `server/sql/023-platform-admin-entitlements.sql` to a COPY of the production database first
   (`psql -1 -v ON_ERROR_STOP=1 -f ...`), then `node dist/db/migrate-cli.js --check`; only then production, before activating the API.
2. In an ISOLATED `*_test` database, `npm run test:db -- test/db/admin.test.ts` MUST pass before production deployment.
   It covers migration 023 use, admin authorization of every route, validation, audit and defaults.
   Not run on the build machine (Docker unavailable).
3. Rollback: the previous API ignores the two new tables. Drop them only if abandoning the feature.

## Linux validation before production (rc.43 supersedes rc.42)

rc.43 = rc.42 + migration 023 now records itself in `schema_migrations` (without it the deploy gate refuses the release). Do not deploy rc.42.

1. Isolated test database (name MUST end in `_test`), as the postgres superuser:

       CREATE ROLE commissaire_test LOGIN PASSWORD '<pw>'; CREATE DATABASE commissaire_test OWNER commissaire_test;

2. From the repo checkout of the release commit:

       cd server && export TEST_DATABASE_URL=postgres://commissaire_test:<pw>@localhost:5432/commissaire_test TEST_DB_NO_DOCKER=1
       npm run test:db -- test/db/admin.test.ts

   Must pass (migration 023 applied, `missingMigrations` empty, every admin route 404/401 for non-admins, validation, audit, defaults).
3. Copy of production: apply 022 then 023 (`psql -1 -v ON_ERROR_STOP=1 -f`), then `node dist/db/migrate-cli.js --check`. Then production, then activate the API, deploy WEB.
4. Bootstrap (own Google account). First, check the user exists with a verified email:

       SELECT u.id FROM users u JOIN user_identities i ON i."userId"=u.id AND i.email=u.email AND i."emailVerified" WHERE u.email='<google email>';

   One row = ok. Then `cd <release>/server && node dist/admin/bootstrap-cli.js <google email>` prints `granted`. Open `/admin`.

## VISION (camera beta)
`vision.enabled` (default off, enforced on the server) and `vision.maxCameras` (default 0, recorded; enforced when the camera heartbeat route exists). The API also needs `VISION_ENABLED=true` (master switch, default off). A race's VISION access follows the account the race was created under, so enable it on the account that owns the beta race.


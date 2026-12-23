# Production deployment: one domain, one Linux server

Production layout (final, 2026-11-02):

```
Browser ── https://commissaire.us ──► Nginx :443 ─┬─ /            → static app  /var/www/commissaire
                                     (same server  ├─ /api/        → PM2 "server-commissaire" 127.0.0.1:5000
                                      as El Niño)  └─ /socket.io/  → same process (WebSocket upgrade)
                                                                       └─► PostgreSQL 127.0.0.1:5432, database "commissaire"
```

- The app is built with `VITE_SERVER_URL=/`: it calls `/api/v1` and
  `/socket.io` on its own origin. No `api.` subdomain, no GitHub Pages.
- PM2: the server's **shared** daemon (user `elnino`). Commissaire is only ever
  the process `server-commissaire`; restart it by name, never `pm2 ... all`.
- Nothing here changes El Niño: not its database, role, processes, or Nginx files.
- Releases are installed **by hand** for now (below). The `deploy.yml` workflow
  only builds, tests and packs the two archives; it publishes nothing.

> The sections further down (deploy gate, `/opt/commissaire-api`, the
> `commissaire` user's own PM2 daemon, `api.commissaire.us`) describe the
> automated design. Its names and port now match production (`server-commissaire`,
> 5000), but it is not installed; use the manual steps until it is.

## Manual release (current process)

Every push to `main` (or "Run workflow" on `deploy.yml`) produces two artifacts
on the run page, each with its SHA-256 in the run summary:

| Artifact | File | Contents |
|---|---|---|
| `web-release` | `web-<UTC time>-<commit>.tar.gz` | `REVISION`, `web/` = the built app (`dist/`) |
| `backend-release` | `<UTC time>-<commit>.tar.gz` | `REVISION`, `server/{dist,sql,node_modules,package*.json}` (production deps only, no `.env`) |

Both can also be packed locally: `npm run build` with `VITE_SERVER_URL=/`, then
`server/deploy/pack-web-release.sh <sha> dist <out>`; and in `server/`
`npm ci && npm run build && deploy/pack-release.sh <sha> <out>`.

On the server, as the admin:

1. **Check** each archive: `sha256sum -c` against the published SHA-256.
2. **Back up** the current app: `cp -a /var/www/commissaire /var/www/commissaire.bak-<date>`,
   and note the API's current release folder.
3. **Database**: run `node dist/db/migrate-cli.js --check` from the new
   release's `server/` (read-only). If it lists missing SQL files, apply exactly
   those from `server/sql/` by hand, in order, then check again. Never run
   `000-create-database.sql` on an existing database.
   **0.2 (migrations 011 and 012):** apply them in order, each as ONE transaction,
   BEFORE starting the new server: `psql -1 -v ON_ERROR_STOP=1 -f sql/011-team-phase1.sql`, then
   `psql -1 -v ON_ERROR_STOP=1 -f sql/012-organizations.sql` (`-1` = single transaction, so a
   failure leaves nothing half-applied). The new API refuses to start until both are recorded.
   **1.2.0 (migration 015, Smart Rider Import):** `psql -1 -v ON_ERROR_STOP=1 -f sql/015-column-mappings.sql`
   (additive: one new table `column_mappings`, no foreign keys, safe to re-run) BEFORE the new API;
   `migrate-cli --check` and the API's start-up check refuse a database without it.
   **Order is binding: migration → API → App.** The 1.1.x API refuses the 1.2.0 app's
   `RidersImported.bibCorrections` (strict schema: an import with renumbered duplicate bibs into a
   shared race would be refused as a whole) and silently drops publish `bibCorrections` (audit lost).
   The old app works unchanged on the new API (every new field is optional).
4. **API**: unpack to a new release folder, link `server/.env` to the shared
   production `.env` (template: `server/deploy/production.env.example`), point
   PM2's `server-commissaire` at it (`server/deploy/ecosystem.config.cjs`; it reads
   `REVISION` into `COMMISSAIRE_RELEASE`) and `pm2 restart server-commissaire`.
   `curl -s http://127.0.0.1:5000/api/v1/health` must report the new commit.
5. **App**: copy `web/` over `/var/www/commissaire` (`cp -a web/. /var/www/commissaire/`).
   Keep the old `assets/` files: pages still open on the old version load them.
6. **Verify**: `https://commissaire.us/` serves the new `index.html`,
   `https://commissaire.us/api/v1/health` reports the commit, and
   `https://commissaire.us/socket.io/?EIO=4&transport=polling` returns a `sid`.

Rollback: restore `/var/www/commissaire` from the backup, and point PM2 back at
the previous API release folder, then `pm2 restart server-commissaire`.
Releases change no schema or data, so the database needs no rollback.

Database `commissaire`, login role `commissaire_app` (the database 001–008 were run on).

## Database connection: loopback, no TLS needed

The API connects to `127.0.0.1`, never to the public database host name.

- **Why this is secure without TLS:** loopback traffic never leaves the
  server's kernel, so there is nothing on the network to read or tamper with.
  The password is still checked (`scram-sha-256`), so authentication is not
  weakened.
- **What the code enforces** (`src/db/tls.ts`, `src/config/env.ts`):
  - A loopback host (`127.0.0.1`, `localhost`, `::1`) uses no TLS unless the
    URL asks for it with `sslmode=require`, `verify-ca` or `verify-full`.
  - Any other host always uses TLS with full certificate verification
    (`docs/server/database.md`, Setup step 5).
  - The API never migrates any database. Migrations stay manual (psql).
  - Tests use their own in-memory database and refuse to read `server/.env`
    or to use a non-local URL. Still, do not run the test suite on the
    production server.
- **Use `127.0.0.1`, not `localhost`**, so name resolution can't send the
  connection anywhere else.
- **Unix sockets** (`host=/var/run/postgresql`) are not supported by the API
  yet. Loopback TCP is the supported setup.

### PostgreSQL access (you apply this; El Niño's lines stay as they are)

Add this line to `pg_hba.conf` for Commissaire's database and role only.
Place it **above** any broader line that would match first, because the first
matching line wins:

```
# Commissaire API on this server (loopback only)
host    commissaire    commissaire_app    127.0.0.1/32    scram-sha-256
```

- Use `host`, not `hostssl`. A `hostssl` line never matches a connection
  without TLS, so the API would be refused with "no pg_hba.conf entry".
  `000-create-database.sql`'s comment suggests `hostssl`; for loopback, use
  `host`.
- Never use `trust` or `peer` for this line.
- Reload without a restart, so El Niño keeps running:
  `SELECT pg_reload_conf();`
- Check that passwords are stored as SCRAM:
  - `SHOW password_encryption;` should return `scram-sha-256`.
  - The role's password must have been set while that was on. As a superuser,
    `SELECT rolpassword LIKE 'SCRAM-SHA-256%' FROM pg_authid WHERE rolname = 'commissaire_app';`
    should return true. If not, run `ALTER ROLE ... PASSWORD` again.
- The role should own only its own database: no SUPERUSER, CREATEDB or
  CREATEROLE. `PUBLIC` must not be able to connect to `commissaire`
  (`verify.sql` check 6).
- **Optional, later.** `listen_addresses` is shared with El Niño, so leave it
  as it is. Once you no longer use DBeaver remotely, you can block remote logins
  to Commissaire's database only, below the loopback line:
  ```
  host    commissaire    all    0.0.0.0/0    reject
  host    commissaire    all    ::/0         reject
  ```
  Until then, keep remote DBeaver access on `hostssl`, limited to your own IP.

## Production `.env`: `/opt/commissaire-api/shared/.env`

It lives only on the server, outside git and outside every release folder.
Owned by `commissaire`, mode `600`; the deploy gate refuses to activate
otherwise. Each release's `server/.env` is a symlink to it, created by the gate
(a release archive containing `server/.env` is refused). The API finds it next
to `server/package.json`, from `dist/server.js` as from `tsx`.

Full template: `server/deploy/production.env.example`. **Comments must sit on
their own line**: the API's `.env` reader keeps a trailing `# ...` as part of
the value, so the annotated lines below are for reading, not for copying.

```
NODE_ENV=production
HOST=127.0.0.1                 # only Nginx reaches the API
PORT=5000                      # production: PM2 "server-commissaire"
DATABASE_URL=postgresql://commissaire_app:<url-encoded password>@127.0.0.1:5432/commissaire
                               # no sslmode: loopback
DB_POOL_MAX=10
# Not needed on loopback: DATABASE_CA_CERT, DATABASE_CA_CERT_FILE,
# DATABASE_TLS_SERVERNAME.

JWT_ACCESS_SECRET=<openssl rand -base64 48>
ACCESS_TOKEN_TTL=15m
REFRESH_TOKEN_DAYS=30

CORS_ORIGINS=https://commissaire.us                 # add https://www.commissaire.us if it serves the app
APP_URL=https://commissaire.us                      # used in invitation links
GOOGLE_CLIENT_IDS=<Commissaire web OAuth client id> # with https://commissaire.us as an authorized origin

MAIL_TRANSPORT=smtp
SMTP_URL=smtps://<user>:<password>@<smtp host>:465
MAIL_FROM=Commissaire <no-reply@commissaire.us>
SMS_ENABLED=false

# Ed25519 key that signs official results. Required in production: without it,
# Finalize returns 503. Generate it once:
#   openssl genpkey -algorithm ed25519
# store it with \n escapes, and keep a backup: changing the key changes future signatures.
RESULTS_SIGNING_KEY=-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----
RESULTS_SIGNING_KEY_ID=prod-2026-10
LOG_LEVEL=info
```

Never leave `CORS_ORIGINS` empty in production: empty means any origin.

## Releases, PM2 and the deploy gate

GitHub Actions builds the API once and ships it as an immutable release; the
server never runs npm or git for a deployment.

```
/opt/commissaire-api/           root:commissaire 1775 (sticky: commissaire cannot rename bin/)
  bin/deploy-gate.sh            root:root 0755  the only command the deploy key can run
  bin/ecosystem.config.cjs      root:root 0644  PM2 app "server-commissaire"
  bin/gate.conf                 root:root 0644  optional: NODE_BIN, PM2_BIN, HEALTH_URL
  shared/.env                   commissaire 0600
  releases/<UTC time>-<commit>/ read-only: REVISION, server/{dist,sql,node_modules,package*.json}, server/.env → shared/.env
  current  -> releases/...      switched atomically (rename)
  previous -> releases/...      the release before current (rollback target)
  incoming/                     upload staging
  state/deploy.log, deploy.lock
```

`server/deploy/deploy-gate.sh` (forced command, runs as `commissaire`, no sudo):

| Command | What it does |
|---|---|
| `receive <id> <sha256>` | Archive on stdin, at most 200 MB. Checks the SHA-256, that every path is `REVISION` or `server/...` (relative, no `..`, printable), that it holds only regular files and directories (no links or devices), that `REVISION` matches the id, the required files, and no `server/.env`. Extracts to `releases/<id>`, links `.env`, makes it read-only. An existing release is never overwritten. |
| `activate <id>` | Node ≥ 20 and `shared/.env` (600, owned by `commissaire`) checked; **read-only schema check** (`node dist/db/migrate-cli.js --check`: files recorded, 17 tables, no foreign keys; never migrates) — on failure nothing changes; `current` switched atomically; PM2 restarts only `server-commissaire`; health must report `{"ok":true,"release":"<commit>"}` within 30 s. On failure: **automatic rollback** to the previous release (health-checked). On success: `previous` updated, `pm2 save`, keeps the 5 newest releases (never current or previous). |
| `rollback [id]` | Back to `previous` (or the named release), schema-checked and health-checked; restores the release it left if that fails. |
| `status` | Current, previous, releases kept, health. |

PM2 runs under the `commissaire` user's own daemon (`~commissaire/.pm2`), so
El Niño's `pm2 restart all`, `pm2 kill` or `pm2 save` never touch Commissaire,
and the reverse. The gate only ever names `server-commissaire`; never use
`pm2 ... all`. Don't reuse, stop or delete the old `commissaire-api` process
until you know what it is. One process only (Socket.IO rooms are in memory).

Before it listens, the API itself also checks the schema read-only and stops,
naming what is missing, if a migration file is not recorded or a table doesn't
exist.

## CI/CD (GitHub Actions)

| Workflow | When | What |
|---|---|---|
| `ci.yml` | Every PR and push (not `main`); called by `deploy.yml` | App: typecheck, lint, tests with coverage, build, build with `VITE_SERVER_URL`, Playwright (local-race regression). Server: typecheck, tests (incl. the real `dist/server.js` and `dist/db/migrate-cli.js`), build, shellcheck, deploy-gate end-to-end test. |
| `deploy.yml` | Push to `main`; or "Run workflow" (choose frontend/backend) | Decides what changed (`server/`, `src/shared/` → backend; anything else but docs → frontend), runs `ci.yml`, then **backend**: build, `pack-release.sh` (archive + SHA-256), approval in environment `production`, `receive` + `activate` over SSH, then checks through Nginx: health reports this commit, Socket.IO handshake, WebSocket upgrade (warning only). **Frontend**: build with `VITE_SERVER_URL`, `verify:dist`, approval in environment `github-pages`, deploy to Pages — after the backend when both deploy. |
| `backend-rollback.yml` | "Run workflow" only | `status`, or `rollback [release]`, approved in `production`. |

Nothing deploys without a manual approval, and database migrations never run
in any workflow: SQL files are applied by hand, before the release that needs
them (the gate's schema check refuses the release until they are).

GitHub configuration (Settings):

| Name | Kind | Value |
|---|---|---|
| `DEPLOY_SSH_KEY` | Secret in environment `production` | Private key of a new ed25519 key pair used only for this |
| `DEPLOY_KNOWN_HOSTS` | Secret in environment `production` | The server's SSH host key line(s), checked against the server's own fingerprint |
| `DEPLOY_HOST` | Variable | `api.commissaire.us` (or `191.215.39.19`) |
| `DEPLOY_USER` | Variable | `commissaire` |
| `DEPLOY_PORT` | Variable (optional) | SSH port if not 22 |
| `VITE_SERVER_URL` | Variable | `https://api.commissaire.us` (unset = the app stays local-only) |
| Environment `production` | Protection | Required reviewer: the owner; deployment branches: `main` only |
| Environment `github-pages` | Protection | Required reviewer: the owner; deployment branches: `main` only |
| Branch `main` | Protection | Require a PR and the CI checks |

### One-time server setup (by hand, as root)

```bash
# User and layout (the old /opt/commissaire/server-OLD is not touched)
id commissaire || adduser --system --group --home /home/commissaire --shell /bin/bash commissaire
# The base is root-owned and sticky: commissaire can create and switch its own
# links (current, previous) but cannot rename or replace the root-owned bin/.
install -d -o root -g commissaire -m 1775 /opt/commissaire-api
install -d -o root -g root -m 0755 /opt/commissaire-api/bin
install -d -o commissaire -g commissaire -m 0755 /opt/commissaire-api/{releases,incoming,state}
install -d -o commissaire -g commissaire -m 0700 /opt/commissaire-api/shared
# Gate and PM2 file from a reviewed checkout of the approved commit
install -o root -g root -m 0755 server/deploy/deploy-gate.sh       /opt/commissaire-api/bin/
install -o root -g root -m 0644 server/deploy/ecosystem.config.cjs /opt/commissaire-api/bin/
# Production settings (edit in place; never echo secrets)
install -o commissaire -g commissaire -m 0600 /dev/null /opt/commissaire-api/shared/.env
# Deploy key: forced command, no shell, no forwarding
install -d -o commissaire -g commissaire -m 0700 /home/commissaire/.ssh
echo 'restrict,command="/opt/commissaire-api/bin/deploy-gate.sh" ssh-ed25519 AAAA... commissaire-deploy' >> /home/commissaire/.ssh/authorized_keys
chown commissaire:commissaire /home/commissaire/.ssh/authorized_keys && chmod 600 /home/commissaire/.ssh/authorized_keys
# PM2 at boot for this user only (separate pm2-commissaire.service)
sudo -iu commissaire pm2 ping
env PATH="$PATH" pm2 startup systemd -u commissaire --hp /home/commissaire
```

A changed `deploy-gate.sh` or `ecosystem.config.cjs` is installed again by
hand, after review; deployments never change `bin/`.

### Rollback

- API: run `backend-rollback.yml` (`rollback`, empty = previous), or on the
  server as `commissaire`: `/opt/commissaire-api/bin/deploy-gate.sh rollback`.
  A failed activation already rolls back by itself.
- App: revert the change on `main` (a PR), or "Run workflow" on `deploy.yml`
  for the frontend after reverting. Unsetting `VITE_SERVER_URL` and deploying
  the frontend makes the app local-only again.
- Database: deployments change no schema or data, so nothing to undo.

## Broadcast Studio (migration 018)

Needed once, with the first release that has it. Off until step 4; even then, only accounts holding a Studio
permission see or use it.

**1. Back up the database** and keep the file with the release notes:

```bash
pg_dump -Fc -h 127.0.0.1 -U commissaire_app commissaire > commissaire-before-018-$(date +%Y%m%dT%H%M%S).dump
pg_restore --list commissaire-before-018-*.dump | head   # the dump must be readable
```

**2. Apply the migration** (additive; safe to re-run), as the role that owns the database:

```bash
psql -h 127.0.0.1 -U commissaire_app -d commissaire -1 -v ON_ERROR_STOP=1 -f server/sql/018-broadcast-studio.sql
node dist/db/migrate-cli.js --check
```

The new API refuses to start without it.

**3. Media storage.** Uploaded advertisements and rider photos are files on disk, outside every release folder and
outside the web root. The folder must be writable by the user the API runs as (`commissaire` below; check with
`ps -o user= -p "$(pm2 pid server-commissaire)"`):

```bash
sudo install -d -o commissaire -g commissaire -m 750 /var/lib/commissaire /var/lib/commissaire/media
```

The API serves the files itself under `/api/v1/media/`; add no Nginx location. Uploads are at most 10 MB, so
`client_max_body_size` on the API location must be at least `12m`. Add the folder to the server's backup, together
with the database: one without the other leaves missing or orphaned files. Each organization is limited to
`STUDIO_QUOTA_MB`.

**4. Settings** in `/opt/commissaire-api/shared/.env`, then restart `server-commissaire` by name:

```
BROADCAST_STUDIO_ENABLED=true
STUDIO_MEDIA_DIR=/var/lib/commissaire/media
STUDIO_QUOTA_MB=200
```

**5. Web server headers.** The planner's TV preview is a same-site frame (`/studio-preview`): the app's Nginx block
must not send `X-Frame-Options: DENY` or `frame-ancestors 'none'`.

**6. Permissions** are given by hand, only to the people the owner names. Everyone else has none: both columns are
`false` by default, and no application code names any account.

**6a. The first user (the owner's instruction): `mictavim@gmail.com`, both permissions.** The account must already
exist (it signs in to the app). The block uses that user's organization if they have exactly one active one, creates
the organization "Commissaire" if they have none, and stops if they have several. Safe to run again.

```bash
psql -h 127.0.0.1 -U commissaire_app -d commissaire -1 -v ON_ERROR_STOP=1 -f studio-grant.sql
```

`studio-grant.sql`:

```sql
DO $$
DECLARE
  who text := 'mictavim@gmail.com';   -- sign-in email, lowercase
  uid uuid;
  org uuid;
  n   integer;
BEGIN
  SELECT id INTO uid FROM users WHERE email = who AND "isActive";
  IF uid IS NULL THEN
    RAISE EXCEPTION 'No active user with this email. Sign in to the app once, then run again.';
  END IF;

  SELECT count(*), min(a.id::text)::uuid INTO n, org
    FROM account_members m JOIN accounts a ON a.id = m."accountId"
   WHERE m."userId" = uid AND m.status = 'active' AND a.type = 'organization' AND a.status = 'active';
  IF n > 1 THEN
    RAISE EXCEPTION 'This user has % active organizations. Ask the owner which one gets the Studio.', n;
  END IF;

  IF n = 0 THEN
    INSERT INTO accounts (type, name, slug, status, "requestedBy")
    VALUES ('organization', 'Commissaire', 'commissaire-studio', 'active', uid)
    RETURNING id INTO org;
    INSERT INTO account_members ("accountId", "userId", role, status, "addedBy")
    VALUES (org, uid, 'owner', 'active', uid);
  END IF;

  UPDATE account_members
     SET "canAdvertise" = true, "canRiderContent" = true, "updatedAt" = now()
   WHERE "accountId" = org AND "userId" = uid;

  INSERT INTO audit_logs ("accountId", "actorUserId", action, "entityType", "entityId", data)
  VALUES (org, uid, 'organization.studio_permissions_granted', 'account_member', uid::text,
          '{"canAdvertise": true, "canRiderContent": true, "by": "database"}');
END
$$;
```

**6b. Check** that exactly this one membership has permissions:

```sql
SELECT u.email, a.name AS organization, m.role, m.status, m."canAdvertise", m."canRiderContent"
  FROM account_members m
  JOIN users u ON u.id = m."userId"
  JOIN accounts a ON a.id = m."accountId"
 WHERE m."canAdvertise" OR m."canRiderContent";
```

**6c. Remove** them again, if asked:

```sql
UPDATE account_members SET "canAdvertise" = false, "canRiderContent" = false, "updatedAt" = now()
 WHERE "userId" = (SELECT id FROM users WHERE email = 'mictavim@gmail.com');
```

**7. Check with that user** (after the API restarted with the settings of step 4):

1. Sign in, open the side menu: "Broadcast Studio" is there. Signed out, or as any other user, it is not.
2. Rider Profiles: create a profile, add a photo and an achievement.
3. Advertisements: upload an image.
4. Race Planner: "+ Add my race" (only races this user **owns** are offered), assign the advertisement, Save.
5. Publish the advertisement; a screen opens only a race that is itself published (race → Info).
6. Delete any test profile and advertisement afterwards.

**Rollback**

- Switch the feature off without a rollback: `BROADCAST_STUDIO_ENABLED=false`, restart `server-commissaire`.
- Roll the API back as below and restore the web backup. The previous release runs with 018 applied (it only adds
  two columns and four tables), so leave the database as it is.
- Restore the database dump only if the data itself is damaged: it discards everything recorded since the dump.
- Keep the media folder; nothing else reads it.

## Nginx: `api.commissaire.us`

This is a new file, `/etc/nginx/sites-available/api.commissaire.us`, enabled
with a symlink in `sites-enabled/`. It doesn't touch El Niño's server blocks.

- The names (`commissaire_api`, `$commissaire_connection_upgrade`) are unique,
  so they can't clash with an existing `upstream` or `map` in El Niño's config.
- The API handles CORS and security headers (helmet, including HSTS), so Nginx
  adds none. Duplicate CORS headers break browsers.

```nginx
upstream commissaire_api {
    server 127.0.0.1:5000;
    keepalive 16;
}

# Socket.IO (WebSocket) upgrade, named for Commissaire only
map $http_upgrade $commissaire_connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 80;
    listen [::]:80;
    server_name api.commissaire.us;

    location /.well-known/acme-challenge/ { root /var/www/certbot; }
    location / { return 301 https://$host$request_uri; }
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;                                  # nginx < 1.25.1: "listen 443 ssl http2;" instead
    server_name api.commissaire.us;

    ssl_certificate     /etc/letsencrypt/live/api.commissaire.us/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/api.commissaire.us/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;

    client_max_body_size 12m;                  # the API accepts 10 MB (start list with course maps)

    # Live updates (Socket.IO, namespace /race on the default /socket.io/ path)
    location /socket.io/ {
        proxy_pass http://commissaire_api;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $commissaire_connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;               # above Socket.IO's 25 s ping interval
        proxy_buffering off;
    }

    # REST API
    location / {
        proxy_pass http://commissaire_api;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
}
```

The API trusts exactly one proxy (`trust proxy` = 1), so rate limits see the
real client IP. Keep Nginx as the only hop: no second proxy or CDN in front of
it without changing that setting.

Order of steps:

1. DNS: an `A` (and `AAAA`, if IPv6) record for `api.commissaire.us`, pointing
   at the server. `commissaire.us` stays on GitHub Pages.
2. Certificate, without letting certbot edit Nginx files:
   - Enable only the port-80 block first.
   - Then run `sudo certbot certonly --webroot -w /var/www/certbot -d api.commissaire.us`.
3. Enable the full file, then `sudo nginx -t && sudo systemctl reload nginx`.
   Use reload, not restart, so El Niño keeps serving.
4. Check: `curl -s https://api.commissaire.us/api/v1/health`.

## React on GitHub Pages

The app stays on GitHub Pages. It uses the server only when it was built with
`VITE_SERVER_URL=https://api.commissaire.us`; without it, the app stays
local-only, as today. `deploy.yml` passes the repository variable
`VITE_SERVER_URL` to the build, so the app goes live with the API only once
that variable is set (and a frontend deploy is approved).

## VISION private beta (camera BIB recognition) — optional, owner only

Off by default (`VISION_ENABLED` unset). Full procedure, licences, compatibility and rollback: `plugins/vision/docs/PRODUCTION.md`.
- Migration `025-vision-beta.sql` is additive: apply it by hand BEFORE `activate`, like every migration (backup first).
- The WEB release contains the lazy camera page `vision-camera/` (code only). The models are NOT in either release: a separate
  archive `vision-assets-<version>.tar.gz` + `vision-assets.SHA256SUMS` is attached to the GitHub release and installed with
  `server/deploy/install-vision-assets.sh <archive> <sums> /opt/commissaire-vision` (versioned, checksum-verified, reused when
  the version matches, `current` symlink = rollback pointer).
- API environment: `VISION_ENABLED=true`, `VISION_ASSETS_DIR=/opt/commissaire-vision/current`. Downloads are ticket-gated and only
  for a platform administrator; nothing is served from the web root. Nginx needs no change (`/api` already proxies).
- Rollback: `VISION_ENABLED=false` + API restart (everything 404s), or re-point `current` at the previous version.

## VISION COLLECT (training pictures) — optional, owner only

Off by default. No migration. Enable with `VISION_COLLECT_ENABLED=true` and `VISION_COLLECT_DIR=<folder outside the
release and web root, writable by the API>`; the pictures are private, can reach 5–20 GB per race and are not in the
database backup. Limits and steps: `docs/vision-collect/VISION-COLLECT-IMPLEMENTATION-PLAN.md`. Rollback: switch off.

# VISION COLLECT — deployment (1.2.1-rc.46)

For the Linux production agent, only after the owner approves. No database migration. Production on 2026-12-24: API rc.44 (025
applied), web rc.45; this release contains both. Both halves (API and web) are released. Enabling is for the owner's account only.

## Release files

Commit `c2b71ad82ca03b8276d00563227bb8abc9ba1645`, built 2026-12-25 into `releases/1.2.1-rc.46-final/`:

| File | SHA-256 |
|---|---|
| `20261225T154939Z-c2b71ad82ca0.tar.gz` (API) | `b1071f8275bb3e21ccd17da1cf1ea12146b1786d631d53449193e067188a925c` |
| `web-20261225T154924Z-c2b71ad82ca0.tar.gz` (WEB) | `e215762d231507564d6302613a74f389c74b1da83e442a8545a1d4a90452814b` |

**Do not deploy the 2026-12-24 archives** in `releases/1.2.1-rc.46/`: that web build picked up a developer's `.env.local`
and switches on Firebase analytics. Build releases from a checkout with no `.env.local`.

## 1. Before

```bash
pg_dump -Fc -h 127.0.0.1 -U commissaire_app commissaire > commissaire-before-rc46-$(date +%Y%m%dT%H%M%S).dump
cp -a /var/www/commissaire /var/www/commissaire.bak-rc46
/opt/commissaire-api/bin/deploy-gate.sh status     # note the current API release
df -h /var/lib                      # 45 GB free for four phones over 4 hours, plus 2 GB headroom
ps -o user= -p "$(pm2 pid server-commissaire)"   # the user the API runs as (commissaire below)
```

With less disk, set `VISION_COLLECT_QUOTA_MB` lower: phones keep what the server refuses.

## 2. Storage folder

```bash
sudo install -d -o commissaire -g commissaire -m 700 /var/lib/commissaire/vision-collect
```

It is outside `/opt/commissaire-api/releases/` (which deployments replace and prune) and outside the web root
`/var/www/commissaire`, so pictures survive deployments and rollbacks, and no URL serves them. `/var/lib/commissaire`
itself must let `commissaire` enter it. Nginx: no new location; the existing `client_max_body_size 12m` covers a picture.

## 3. Release

`sha256sum -c SHA256SUMS`, then as `commissaire`:

```bash
/opt/commissaire-api/bin/deploy-gate.sh receive 20261225T154939Z-c2b71ad82ca0 b1071f8275bb3e21ccd17da1cf1ea12146b1786d631d53449193e067188a925c < 20261225T154939Z-c2b71ad82ca0.tar.gz
/opt/commissaire-api/bin/deploy-gate.sh activate 20261225T154939Z-c2b71ad82ca0
```

Web, as the admin: unpack, `cp -a web/. /var/www/commissaire/` (keep the old `assets/`). The module is still off.
`docs/server/deployment.md` still calls the deploy gate "not installed"; the rc.44 release notes use it. If
`deploy-gate.sh` is absent, follow that file's manual release steps instead.

## 4. Settings, in `/opt/commissaire-api/shared/.env`

```
VISION_COLLECT_ENABLED=true
VISION_COLLECT_DIR=/var/lib/commissaire/vision-collect
VISION_COLLECT_USERS=mictavim@gmail.com
VISION_COLLECT_MAX_CAMERAS=4
VISION_COLLECT_QUOTA_MB=45000
VISION_COLLECT_MIN_FREE_MB=2048
VISION_COLLECT_RETENTION_DAYS=365
```

Retention: a race's dataset untouched for 365 days is deleted automatically (0 = keep until deleted by hand).

The account must also be a platform administrator and have a verified Google sign-in:

```bash
cd /opt/commissaire-api/current/server && node dist/admin/bootstrap-cli.js mictavim@gmail.com
```

Restart only `server-commissaire`, by name.

## 5. Check

- `pm2 logs server-commissaire` shows `vision dataset storage ready` with the folder. An error there names the problem.
- Signed in with Google as the owner, `https://commissaire.us/vision-collect` shows the server folder and free space.
- Signed in as anyone else (or signed out): "Not available"; `/api/v1/collect/races` answers 404.
- After the next deployment, the same page still lists the datasets.

## Backup, export, deletion

- Export: **Export (.tar)** per race on `/vision-collect` (streamed; needs no server disk). Or back up the folder.
  It is not part of the database backup.
- Delete: **Delete dataset** per race, type `DELETE`. It cannot be undone, and phones cannot bring the pictures back.

## Switch off / roll back

- Switch off: `VISION_COLLECT_ENABLED=false` and restart `server-commissaire`: every route answers 404, the files stay.
- API back to rc.44: `/opt/commissaire-api/bin/deploy-gate.sh rollback` (health must report `3993a3f…`).
- Web back: `cp -a /var/www/commissaire.bak-rc46/. /var/www/commissaire/`.
- Database: no change, nothing to restore. The picture folder is left as it is.

## Phone test

1. Phone browser: `https://commissaire.us`, sign in **with Google** as the owner. Open the race once.
2. Race → Schedule → Manage → VISION COLLECT (or LIVE → plug). Allow the camera. Tap the quadrant, **GO**.
3. Follow `VISION-COLLECT-FIELD-TEST.md`. Use a test race first.

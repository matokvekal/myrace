# VISION COLLECT — implementation plan and status

Branch `feature/vision-collect`. No BMAD setup is present in this working tree, so this plan and the design document take its place.

| Phase | Content | Status |
|---|---|---|
| 1 | Design, event integration, feature gating, plugin menu | done |
| 2 | Camera screen, continuous capture, rolling buffer | done |
| 3 | Crossing association, local storage, annotations | done |
| 4 | Upload, private dataset page, export, delete, retention | done |
| 5 | Focused tests, independent QA, field-trial preparation | tests and QA done; **real-phone trial not done** |

## Where it is

`plugins/vision-collect/` (phone), `server/src/collect/` (API), `src/shared/collect/` (format), `src/app/plugins/` (discovery).
Menu entry: LIVE → plug icon, and Schedule → Manage (to set up before the start).

## Tests

- `plugins/vision-collect/tests/engine.test.ts` — window, lifecycle, shared pictures, duplicates and cancellations, delayed
  and late events, offline, resume after reload, storage limit, wave transitions, refused account.
- `server/test/db/vision-collect.test.ts` — permissions, switch off, feed, four cameras, idempotent upload, checksum,
  labels and corrections, export, delete, race log unchanged.
- `tests/vision-collect.spec.ts` — real browser, fake camera, mocked server: menu → position → GO → upload, portrait and
  landscape, reload resume, unauthorised account.

## Release and deployment (only with the owner's approval)

1. Full regression once, bump `src/app/version.json`, build, pack as in `AGENTS.md` §6. **No migration.**
2. On the server: create the dataset folder outside the release and web root, writable by the API, and add to `.env`:

```
VISION_COLLECT_ENABLED=true
VISION_COLLECT_DIR=/var/lib/commissaire/vision-dataset
# optional: VISION_COLLECT_USERS, VISION_COLLECT_MAX_CAMERAS=4, VISION_COLLECT_RETENTION_DAYS=365,
#           VISION_COLLECT_QUOTA_MB=20000, VISION_COLLECT_MIN_FREE_MB=2048
```

3. The owner's account must be a platform administrator (`bootstrap-cli`, already in the rc.44 notes) and must have
   signed in with **Google** at least once.
4. Nginx: `client_max_body_size 12m` of `docs/server/deployment.md` already covers the pictures (under 1.5 MB each).
5. Smoke check: `GET /api/v1/collect/access` is 200 for the owner and 404 for another account.
6. Rollback: `VISION_COLLECT_ENABLED` off. Collected files stay until deleted.

## Later, not in this phase

Annotation/verification tool, training, using VISION's recognition on the collected set, billing, QR pairing, RFID.

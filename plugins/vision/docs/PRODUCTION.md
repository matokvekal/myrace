# VISION private beta in production

Private, experimental, not a commercial product. Only the owner's verified account can use it.

## What ships where

| Part | Where | Who can load it |
|---|---|---|
| Camera page and Web Workers (`dist/vision-camera/`, code only, ~300 kB) | the WEB release, lazy: loaded only inside the CAMERA modal | nobody else ever requests it: the modal and its menu entries exist only for the platform administrator |
| Models (PaddleOCR PP-OCRv5 / v6, YOLOX) and ONNX Runtime WASM (~57 MB) | separate archive `vision-assets-<version>.tar.gz` + `vision-assets.SHA256SUMS`, unpacked on the server into `VISION_ASSETS_DIR`. **Never in Git, never in the WEB release, never in the web root** | `POST /api/v1/vision/assets/ticket` (signed-in platform administrator, master switch on) returns a 12 h signed path; each download re-checks that the user is still an administrator; only files listed in `manifest.json` are served; everyone else gets 404 |
| Observations, cameras, mode | PostgreSQL, migration 025 (additive, no foreign keys) | server routes, member + platform administrator + customer entitlement |
| Evidence photos | the camera phone only (7 days); sent on a judge's request, never stored on the server | |

Not packaged: `digits-crnn` (the Custom numeric model: trained on Windows system fonts, licence not cleared) and every training
checkpoint. The production camera page hides that choice.

## Licences (checked 2026-12-18)

PaddleOCR (PP-OCRv5/v6 weights, as recorded in `recognition/models.json`) Apache-2.0; YOLOX Apache-2.0; ONNX Runtime MIT. The
code licences were re-read from each repository's licence file through the GitHub API. Notices ship inside `manifest.json`
(`licences`). The register with the other candidates is `PLATE-DETECTOR-PLAN.md` section 5.

## Compatibility

`VISION_ASSETS_COMPAT` (server/src/vision/assets.ts) must equal `compat` in the archive's manifest, otherwise the API answers 503
`vision_assets_unavailable` and the camera says so. Change the number whenever the camera code and the model files stop fitting.
The manifest `version` is a hash of every file's SHA-256: the installer reuses an installed copy of the same version after
re-verifying every checksum.

## Make and install the archive (the models exist only on the owner's PC: `npm run assets` in `plugins/vision`)

```
node plugins/vision/tools/pack-vision-assets.mjs <out dir>          # prints VISION_ASSETS_VERSION, SHA256
# attach vision-assets-<version>.tar.gz and vision-assets.SHA256SUMS to the GitHub release
# on the server (as the deploy user):
server/deploy/install-vision-assets.sh vision-assets-<version>.tar.gz vision-assets.SHA256SUMS /opt/commissaire-vision
```

Layout: `/opt/commissaire-vision/releases/<version>/` (kept) and `current -> releases/<version>`. API environment:
`VISION_ENABLED=true`, `VISION_ASSETS_DIR=/opt/commissaire-vision/current`, then restart `server-commissaire`.

## Order of a release that includes VISION

1. Back up the production database.
2. Apply `server/sql/025-vision-beta.sql` by hand (`psql`, additive, idempotent), then `npm run check:schema`.
3. Install the API and WEB releases as usual (the schema check run before activation fails until 025 is applied).
4. Install the vision-assets archive; set `VISION_ASSETS_DIR`; `VISION_ENABLED=true` only when ready.
5. Grant the owner: the owner signs in with Google once (verified email), then on the server
   `node dist/admin/bootstrap-cli.js <owner email>` (the only way to become a platform administrator).
6. In Admin Management enable `vision.enabled` (and `vision.maxCameras`) for the owner's customer. Entitlement alone never lets
   another user in: the server also requires platform administrator.

## Activate CAMERA

Sign in with the owner's Google account, open a race, LIVE: a camera icon appears beside the voice/plug icons; the race menu has a
VISION entry. A normal user sees neither, and the same URLs answer 404.

## Rollback

- Switch off at once, no deploy: `VISION_ENABLED=false`, restart the API. Every VISION route, the ticket and every download answer
  404; the race engine takes its normal path.
- Models: `ln -sfn releases/<previous version> /opt/commissaire-vision/current` (all versions stay on disk), restart not needed.
- API / WEB: the existing gate (`deploy-gate.sh rollback`) and the web backup, unchanged.
- Database: nothing needs to be undone (additive). To remove completely:
  `DROP TABLE vision_observations, vision_cameras, vision_race_settings; DELETE FROM schema_migrations WHERE version = '025-vision-beta';`
  (the rollback SQL and a second apply of 025 were run on an empty PostgreSQL database without error). The schema check
  (`npm run check:schema`) reports a migration file that is not recorded, so remove the `025` record only together with the API
  release that no longer ships that file.

## What is verified and what is not

Verified: authorization (database tests), ticket forgery/expiry/revocation, allow-listed files, master switch, duplicate prevention,
the three modes, lazy loading boundaries. Not verified: a physical phone in a real race; real-time recognition accuracy (OCR ran
~1.5 fps on the development PC).

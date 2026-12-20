-- 025 — VISION camera beta (feature-gated; see plugins/vision/docs/BETA-PLAN.md).
--
-- Additive only: three new tables, safe to re-run, no foreign keys (policy 006), nothing existing is altered.
-- SHADOW BY CONSTRUCTION: nothing here is read by the race engine and no VISION route writes race_events, riders,
-- categories or races, so camera observations cannot change an official result. Images are NEVER stored here.
--   vision_race_settings  one row per race: the mode (COMMISSAIRE_ONLY unless a later phase allows another).
--   vision_cameras        one row per camera device and race: name, role, position, last heartbeat and its health numbers.
--   vision_observations   what a camera saw at a crossing: the ORIGINAL capture time (never the upload time) and what each
--                         recognition model read. Idempotent by the client-made id.
-- Rollback: DROP TABLE vision_observations, vision_cameras, vision_race_settings;
--           DELETE FROM schema_migrations WHERE version = '025-vision-beta';

CREATE TABLE IF NOT EXISTS vision_race_settings (
  "raceUuid"  uuid PRIMARY KEY,
  mode        text NOT NULL DEFAULT 'COMMISSAIRE_ONLY' CHECK (mode IN ('COMMISSAIRE_ONLY', 'CAMERA_ONLY', 'HYBRID')),
  "updatedBy" uuid,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vision_cameras (
  "raceUuid"       uuid NOT NULL,
  "cameraId"       uuid NOT NULL,
  "userId"         uuid NOT NULL,
  name             text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  role             text NOT NULL CHECK (role IN ('front', 'rear')),
  position         text NOT NULL DEFAULT '' CHECK (char_length(position) <= 80),
  "evidenceCamera" boolean NOT NULL DEFAULT false,
  models           text[] NOT NULL DEFAULT '{}',
  health           jsonb NOT NULL DEFAULT '{}'::jsonb,
  "firstSeenAt"    timestamptz NOT NULL DEFAULT now(),
  "lastSeenAt"     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("raceUuid", "cameraId")
);

CREATE TABLE IF NOT EXISTS vision_observations (
  id            uuid PRIMARY KEY,
  "raceUuid"    uuid NOT NULL,
  "cameraId"    uuid NOT NULL,
  "trackId"     integer NOT NULL,
  -- when the camera saw the crossing (capture clock, ms since epoch) and how sure that time is
  "capturedAt"  timestamptz NOT NULL,
  "uncertaintyMs" integer NOT NULL CHECK ("uncertaintyMs" >= 0),
  estimated     boolean NOT NULL DEFAULT false,
  wave          integer,
  -- [{model, strategy, bib, confidence, reads}] one entry per recognition model, kept separate
  reads         jsonb NOT NULL DEFAULT '[]'::jsonb,
  confidence    jsonb,
  "hasEvidence" boolean NOT NULL DEFAULT false,
  "receivedAt"  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vision_observations_race_idx ON vision_observations ("raceUuid", "capturedAt");
CREATE INDEX IF NOT EXISTS vision_cameras_seen_idx ON vision_cameras ("raceUuid", "lastSeenAt");

INSERT INTO schema_migrations (version) VALUES ('025-vision-beta') ON CONFLICT (version) DO NOTHING;

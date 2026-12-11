-- 020 — Race report (TASK-028 phase 3).
--
--   race_reports       One observation / incident written by an official. Never edited or deleted;
--                      only "included" (in the final report) is changed. The id comes from the
--                      device, so an entry sent again after a lost connection is stored once.
--   race_report_final  The final report's own text, one row per race.
--
-- Additive only, no foreign keys (policy 006), no triggers or functions. Safe to re-run.

CREATE TABLE IF NOT EXISTS race_reports (
  id             uuid PRIMARY KEY,
  "raceUuid"     uuid NOT NULL,
  "authorUserId" uuid NOT NULL,
  "authorName"   text NOT NULL,
  rider          text NOT NULL DEFAULT '',
  location       text NOT NULL DEFAULT '',
  body           text NOT NULL,
  "recordedAt"   timestamptz NOT NULL,
  "createdAt"    timestamptz NOT NULL DEFAULT now(),
  included       boolean NOT NULL DEFAULT false,
  CONSTRAINT race_reports_lengths CHECK (char_length(body) BETWEEN 1 AND 2000 AND char_length(rider) <= 120 AND char_length(location) <= 120)
);
CREATE INDEX IF NOT EXISTS race_reports_race_idx ON race_reports ("raceUuid", "recordedAt");

CREATE TABLE IF NOT EXISTS race_report_final (
  "raceUuid"  uuid PRIMARY KEY,
  comments    text NOT NULL DEFAULT '',
  summary     text NOT NULL DEFAULT '',
  "updatedBy" uuid NOT NULL,
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT race_report_final_lengths CHECK (char_length(comments) <= 5000 AND char_length(summary) <= 5000)
);

INSERT INTO schema_migrations (version) VALUES ('020-race-reports') ON CONFLICT (version) DO NOTHING;

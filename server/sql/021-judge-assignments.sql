-- 021 — TEAM judge assignment (TASK-029).
--
-- Additive only: two new NULLable columns, a backfill that only fills NULLs, indexes.
-- No foreign keys (policy 006), no triggers or functions. Safe to re-run.
--
--   invitations."displayName"   The name the race manager typed for a judge added by email. A pending
--                               assignment IS an invitation row addressed to an email / user (its link
--                               secret is never shown), so no second identity table exists.
--   race_members."activatedAt"  When the member's access last started (joined, or restored after removal).
--                               "Synced" = a device of this user reported its cursor (sync_cursors) after it.
--   Indexes                     Finding a judge's assignments by email / user inside one race.

ALTER TABLE invitations ADD COLUMN IF NOT EXISTS "displayName" text;
ALTER TABLE race_members ADD COLUMN IF NOT EXISTS "activatedAt" timestamptz;
UPDATE race_members SET "activatedAt" = "createdAt" WHERE "activatedAt" IS NULL;

CREATE INDEX IF NOT EXISTS invitations_race_email_idx ON invitations ("raceUuid", email) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS invitations_race_user_idx ON invitations ("raceUuid", "userId") WHERE "userId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS race_members_user_race_idx ON race_members ("userId", "raceUuid");
CREATE INDEX IF NOT EXISTS sync_cursors_race_user_idx ON sync_cursors ("raceUuid", "userId");

INSERT INTO schema_migrations (version) VALUES ('021-judge-assignments') ON CONFLICT (version) DO NOTHING;

-- 017 — UCI 80% / LAPPED rules, part 2: the commissaire's removal decision.
--
-- Additive only: nullable columns on riders and a widened CHECK. No row is changed or deleted, no
-- foreign keys (policy, see 006), no triggers/functions. Safe to re-run (IF NOT EXISTS / DROP ... IF EXISTS).
--
--   riders."removedRule"    'pct80' | 'lapped' | NULL.  NULL = not removed (every existing rider).
--   riders."removedAt"      race-clock time (epoch ms) of the removal decision.
--   riders."removedLaps"    laps the rider had completed when removed (kept in step by the rules engine).
--   riders."removedSeq"     race_events.seq of the removal: the deterministic final tie-breaker.
--   riders."removedPolicy"  version of the classification policy the category was ranked under
--                           ("commissaire-removal-v1"); frozen per category so a later policy never
--                           reorders results already approved or signed.
--   race_events.type        + 'RiderRemoved' (rule = pct80 | lapped | null to reinstate).
--
-- A removed rider is NOT a DNF: status is untouched. Rollback: DROP the five columns and restore
-- the previous CHECK list (013's) — only after no 'RiderRemoved' event exists.

ALTER TABLE riders ADD COLUMN IF NOT EXISTS "removedRule" text CHECK ("removedRule" IN ('pct80', 'lapped'));
ALTER TABLE riders ADD COLUMN IF NOT EXISTS "removedAt" bigint;
ALTER TABLE riders ADD COLUMN IF NOT EXISTS "removedLaps" integer;
ALTER TABLE riders ADD COLUMN IF NOT EXISTS "removedSeq" bigint;
ALTER TABLE riders ADD COLUMN IF NOT EXISTS "removedPolicy" text;

ALTER TABLE race_events DROP CONSTRAINT IF EXISTS race_events_type_check;
ALTER TABLE race_events ADD CONSTRAINT race_events_type_check CHECK (type IN (
  'AddLap', 'Undo', 'RiderFinished', 'LapCountCorrection', 'StatusCorrection', 'RiderRemoved',
  'WaveStarted', 'WaveFinished', 'CategoryFinished',
  'CategoryAdded', 'CategoryEdited', 'CategoryDeleted',
  'RiderAdded', 'RiderEdited', 'RiderNameCorrected', 'RiderDeleted', 'RidersImported',
  'RiderCheckedIn', 'CommentSet', 'RaceEdited', 'SettingChanged',
  'MemberChanged', 'Finalized', 'Amended',
  'RaceAdmin'));

INSERT INTO schema_migrations (version) VALUES ('017-uci-removal') ON CONFLICT (version) DO NOTHING;

-- Verification (read-only). Expected: removed_riders = 0 on a database that never used the feature; the CHECK lists RiderRemoved.
SELECT count(*) FILTER (WHERE "removedRule" IS NOT NULL) AS removed_riders, count(*) AS riders FROM riders;
SELECT pg_get_constraintdef(oid) LIKE '%RiderRemoved%' AS type_check_ok FROM pg_constraint WHERE conname = 'race_events_type_check';

-- 016 — UCI 80% / LAPPED rules, part 1: the per-category switches.
--
-- Additive only: two boolean columns, both OFF by default, so every existing category keeps
-- exactly the behaviour it has today. No row is changed or deleted, no foreign keys (policy,
-- see 006), no triggers/functions. Safe to re-run (IF NOT EXISTS).
--
--   categories."rule80"      the organizer enabled the UCI 80% rule for this category (default false)
--   categories."ruleLapped"  the organizer enabled the UCI lapped-rider rule for this category (default false)
--
-- The switches only ENABLE alerts and the removal buttons; nothing is ever removed automatically.
-- The rider removal columns and the new RiderRemoved action come with migration 017.
-- Rollback: ALTER TABLE categories DROP COLUMN "rule80", DROP COLUMN "ruleLapped"; (nothing reads them before this release).

ALTER TABLE categories ADD COLUMN IF NOT EXISTS "rule80" boolean NOT NULL DEFAULT false;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS "ruleLapped" boolean NOT NULL DEFAULT false;

INSERT INTO schema_migrations (version) VALUES ('016-uci-rule-flags') ON CONFLICT (version) DO NOTHING;

-- Verification (read-only). Expected: both columns exist, every row false.
SELECT count(*) FILTER (WHERE "rule80" OR "ruleLapped") AS categories_with_rules_on, count(*) AS categories FROM categories;

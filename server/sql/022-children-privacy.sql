-- 022 — Children's privacy (TASK-031, Phase A).
--
-- Additive only: three NULLable boolean columns (NULL = off), no backfill needed, safe to re-run.
-- Existing races behave exactly as before.
--
--   categories."childrenCategory"      public pages show first-name initial + surname ("D. Cohen")
--   categories."showFullNamePublicly"  organizer confirmed publication consent: full names allowed publicly
--   riders."hideNamePublicly"          organizer hides this rider's name publicly (bib only); overrides the category
--
-- Rollback: ALTER TABLE categories DROP COLUMN "childrenCategory", DROP COLUMN "showFullNamePublicly";
--           ALTER TABLE riders DROP COLUMN "hideNamePublicly";  (nothing reads them before this release).

ALTER TABLE categories ADD COLUMN IF NOT EXISTS "childrenCategory" boolean DEFAULT false;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS "showFullNamePublicly" boolean DEFAULT false;
ALTER TABLE riders ADD COLUMN IF NOT EXISTS "hideNamePublicly" boolean DEFAULT false;

INSERT INTO schema_migrations (version) VALUES ('022-children-privacy') ON CONFLICT (version) DO NOTHING;

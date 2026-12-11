-- 019 — TEAM roles (TASK-028 phase 2).
--
--   New member role 'approve' (approves results, changes nothing).
--   The finish judge ('counter') no longer corrects results or approves by itself, so nobody loses
--   a right they have today:
--     counter members, invitations and trial links also get 'results';
--     counter / results holders get permissions.approveCategories (category approval as before,
--     never the race-wide approval).
--
-- Data changes and constraint widening only: no new tables or columns, no foreign keys, no triggers
-- or functions. Safe to re-run: the backfill is skipped once the constraint knows 'approve', so
-- judges set up after this migration are never widened. Apply it together with the 019 API.

UPDATE race_members SET roles = array_append(roles, 'results'), "updatedAt" = now()
WHERE 'counter' = ANY(roles) AND NOT ('results' = ANY(roles))
  AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'race_members_roles_known' AND pg_get_constraintdef(oid) LIKE '%approve%');
UPDATE invitations SET roles = array_append(roles, 'results')
WHERE 'counter' = ANY(roles) AND NOT ('results' = ANY(roles))
  AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'race_members_roles_known' AND pg_get_constraintdef(oid) LIKE '%approve%');
UPDATE trial_links SET roles = array_append(roles, 'results')
WHERE 'counter' = ANY(roles) AND NOT ('results' = ANY(roles))
  AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'race_members_roles_known' AND pg_get_constraintdef(oid) LIKE '%approve%');

UPDATE race_members SET permissions = permissions || '{"approveCategories": true}'::jsonb, "updatedAt" = now()
WHERE roles && ARRAY['counter', 'results']::text[] AND NOT ('admin' = ANY(roles))
  AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'race_members_roles_known' AND pg_get_constraintdef(oid) LIKE '%approve%');
UPDATE invitations SET permissions = permissions || '{"approveCategories": true}'::jsonb
WHERE roles && ARRAY['counter', 'results']::text[] AND NOT ('admin' = ANY(roles))
  AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'race_members_roles_known' AND pg_get_constraintdef(oid) LIKE '%approve%');
UPDATE trial_links SET permissions = permissions || '{"approveCategories": true}'::jsonb
WHERE roles && ARRAY['counter', 'results']::text[]
  AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'race_members_roles_known' AND pg_get_constraintdef(oid) LIKE '%approve%');

ALTER TABLE invitations DROP CONSTRAINT IF EXISTS invitations_roles_known;
ALTER TABLE invitations ADD CONSTRAINT invitations_roles_known
  CHECK (roles <@ ARRAY['admin', 'start', 'counter', 'checkin', 'results', 'approve', 'viewer']::text[]);
ALTER TABLE race_members DROP CONSTRAINT IF EXISTS race_members_roles_known;
ALTER TABLE race_members ADD CONSTRAINT race_members_roles_known
  CHECK (roles <@ ARRAY['admin', 'start', 'counter', 'checkin', 'results', 'approve', 'viewer']::text[]);

INSERT INTO schema_migrations (version) VALUES ('019-team-roles') ON CONFLICT (version) DO NOTHING;

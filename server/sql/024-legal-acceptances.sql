-- 024 — Who accepted which version of which legal document, and when.
--
-- Additive only: one new table, safe to re-run. No foreign keys (policy, see 006).
-- Rows are evidence: the API only inserts them, and deleting a race does not remove them.
--   document    terms | privacy | publication | experimental
--   context     registration | renewal | publication | activation
--   "raceUuid"  set only for document = 'publication' (the organizer's confirmation)
-- Rollback: DROP TABLE legal_acceptances; DELETE FROM schema_migrations WHERE version = '024-legal-acceptances';

CREATE TABLE IF NOT EXISTS legal_acceptances (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId"      uuid NOT NULL,
  document      text NOT NULL CHECK (document IN ('terms', 'privacy', 'publication', 'experimental')),
  version       text NOT NULL CHECK (char_length(version) BETWEEN 1 AND 40),
  context       text NOT NULL CHECK (context IN ('registration', 'renewal', 'publication', 'activation')),
  language      text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'he')),
  "raceUuid"    uuid,
  "acceptedAt"  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS legal_acceptances_user_idx ON legal_acceptances ("userId", document, version);

INSERT INTO schema_migrations (version) VALUES ('024-legal-acceptances') ON CONFLICT (version) DO NOTHING;

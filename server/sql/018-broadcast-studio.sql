-- 018 — Broadcast Studio MVP (docs/broadcast-studio/MVP-SPECIFICATION.md).
--
--   account_members."canAdvertise" / "canRiderContent"
--       Explicit Studio permissions, off by default, granted by hand in the database
--       (docs/server/deployment.md "Broadcast Studio").
--   race_broadcast   One row per race an organization manages in the Studio: master
--                    switch, emergency stop, timing, assigned ads and riders.
--   studio_ads       One advertisement (image, video or text). `published` NULL = not on air.
--   rider_profiles   Rider content. Birth YEAR only (approved exception to the privacy
--                    check, see verify.sql); publication needs recorded consent.
--   broadcast_plays  Daily totals reported by venue screens.
--
-- Everything is off by default. Additive only, no foreign keys (policy 006), no triggers
-- or functions. Safe to re-run.

ALTER TABLE account_members
  ADD COLUMN IF NOT EXISTS "canAdvertise" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "canRiderContent" boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS race_broadcast (
  "raceUuid"          uuid PRIMARY KEY,
  "accountId"         uuid NOT NULL,
  enabled             boolean NOT NULL DEFAULT false,
  stopped             boolean NOT NULL DEFAULT false,
  leaders             boolean NOT NULL DEFAULT false,
  selected            boolean NOT NULL DEFAULT false,
  "breakEveryMin"     integer NOT NULL DEFAULT 5 CHECK ("breakEveryMin" BETWEEN 2 AND 60),
  "spotlightEveryMin" integer NOT NULL DEFAULT 3 CHECK ("spotlightEveryMin" BETWEEN 1 AND 30),
  "spotlightSec"      integer NOT NULL DEFAULT 10 CHECK ("spotlightSec" BETWEEN 6 AND 20),
  "guardBeforeMin"    integer NOT NULL DEFAULT 3 CHECK ("guardBeforeMin" BETWEEN 3 AND 15),
  "guardAfterMin"     integer NOT NULL DEFAULT 2 CHECK ("guardAfterMin" BETWEEN 2 AND 15),
  "guardFinishSec"    integer NOT NULL DEFAULT 60 CHECK ("guardFinishSec" BETWEEN 60 AND 600),
  "adIds"             uuid[] NOT NULL DEFAULT '{}',
  riders              jsonb NOT NULL DEFAULT '[]',   -- [{riderUuid, profileId, selected}], in display order
  rev                 integer NOT NULL DEFAULT 1,
  "updatedAt"         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS race_broadcast_account_idx ON race_broadcast ("accountId");

CREATE TABLE IF NOT EXISTS studio_ads (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "accountId"   uuid NOT NULL,
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  kind          text NOT NULL CHECK (kind IN ('image', 'video', 'text')),
  file          text,
  "fileBytes"   integer NOT NULL DEFAULT 0 CHECK ("fileBytes" >= 0),
  body          text CHECK (char_length(body) <= 200),
  placements    text[] NOT NULL DEFAULT '{}',
  "durationSec" integer NOT NULL DEFAULT 10 CHECK ("durationSec" BETWEEN 5 AND 20),
  "minIntervalMin" integer CHECK ("minIntervalMin" BETWEEN 1 AND 240),
  "startsOn"    date,
  "endsOn"      date,
  published     jsonb,
  "createdAt"   timestamptz NOT NULL DEFAULT now(),
  "updatedAt"   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS studio_ads_account_idx ON studio_ads ("accountId");

CREATE TABLE IF NOT EXISTS rider_profiles (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "accountId"       uuid NOT NULL,
  "firstName"       text NOT NULL CHECK (char_length("firstName") BETWEEN 1 AND 60),
  "lastName"        text NOT NULL CHECK (char_length("lastName") BETWEEN 1 AND 60),
  "birthYear"       integer CHECK ("birthYear" BETWEEN 1900 AND 2100),
  gender            text CHECK (gender IN ('female', 'male')),
  team              text CHECK (char_length(team) <= 80),
  biography         text CHECK (char_length(biography) <= 300),
  achievements      jsonb NOT NULL DEFAULT '[]',
  photo             text,
  "photoBytes"      integer NOT NULL DEFAULT 0 CHECK ("photoBytes" >= 0),
  "consentBy"       text CHECK (char_length("consentBy") <= 80),
  "consentGuardian" boolean NOT NULL DEFAULT false,
  "consentAt"       timestamptz,
  published         jsonb,
  "createdAt"       timestamptz NOT NULL DEFAULT now(),
  "updatedAt"       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rider_profiles_account_idx ON rider_profiles ("accountId");

CREATE TABLE IF NOT EXISTS broadcast_plays (
  "raceUuid" uuid NOT NULL,
  "accountId" uuid NOT NULL, -- history stays with the organization after a race is removed from the Studio
  "itemId"   uuid NOT NULL,
  day        date NOT NULL,
  placement  text NOT NULL CHECK (placement IN ('break', 'spotlight')),
  plays      integer NOT NULL DEFAULT 0 CHECK (plays >= 0),
  seconds    integer NOT NULL DEFAULT 0 CHECK (seconds >= 0),
  PRIMARY KEY ("raceUuid", "itemId", day, placement)
);

INSERT INTO schema_migrations (version) VALUES ('018-broadcast-studio') ON CONFLICT (version) DO NOTHING;

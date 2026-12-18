# Broadcast Studio: MVP specification

**Status:** approved, implemented and released in 1.2.1-rc.22 (see `PROGRESS.md`). **Date:** 2026-12-04 · **Baseline:** `main` `de92756` (1.2.1-rc.21) ·
**Branch:** `feature/broadcast-studio`



## 1. Scope

Four screens that feed content into the TV that already exists.

| In | Out |
|---|---|
| Race Planner, Rider Profiles, Advertisements, Activity Log | approval workflow, campaigns, advertisers, versions and rollback |
| Two explicit permissions, Save and Publish | analytics, reports, screen pairing, user management screens |
| Storage limits, consent, emergency stop, race moment protection | CSV or API rider import, automatic achievements, Spotlight sponsor, vertical banners, mobile placements |

Everything is off by default. With nothing published, every screen is exactly as today.

## 2. Reuse and additions

### Reused

| Existing | Used for |
|---|---|
| `accounts` (organization) and `account_members` | who owns content |
| `audit_logs` and `logAudit` | administrative history, table unchanged |
| `AdvertisingConfig`, `AdvertisingSource`, `select.ts`, `safety.ts`, `AdSlot` | choosing, checking and showing ads |
| Commercial break (`interlude.ts`) and bumpers | full-screen ads |
| TV rotation engine and the approved Modern and Classic layouts | no design change |
| `SpotlightSource` and the Spotlight scene | rider photo, biography, achievements |
| Public race feed | carrying the "content changed" and "stopped" signal |
| Share-token HMAC technique (`public/shareToken.ts`) | the venue screen link |
| Development race simulator (`broadcast/dev/`) | preview, loaded only inside the Studio |

### Added

- 4 tables and 2 columns (§4).
- A small studio router in the existing API, and a media folder on the server disk.
- A lazy `/studio` route with four screens.
- One server `AdvertisingSource` and one `SpotlightSource`.
- One timing rule that blocks interruptions at critical moments (§7).
- **No new npm dependency, service or process.**

## 3. Permissions and races

- `account_members.canAdvertise` and `account_members.canRiderContent`, both `false` by default.
  Owners and admins also need them ticked. The server checks them on every request.
- **They are granted by hand in the database**, as organization owners and admins are today. Organizations and their
  members are also set up by hand: there is no organization UI in the app.
- Removing a member must reset both columns, so rejoining does not restore them. [change to existing code]
- Without a permission there is no Studio entry, and the API answers 404.
- Race creation and race roles do not change.

| Action | Needs |
|---|---|
| Advertisements | `canAdvertise` |
| Rider profiles, consent, photos | `canRiderContent` |
| Race Planner, broadcast settings, emergency stop, Activity Log | either |

**Linking a race.** The app never sends an organization when it creates a race, so races made in the app belong to
personal accounts. The race **owner**, holding a Studio permission, adds the race to the organization in the Planner.
The race itself is not moved and nobody gains judging rights. The organization's Studio users can then read that
race's start list (name, bib, category, team) to link profiles. The owner can remove the link at any time.

## 4. Data

Additive migration `server/sql/018-broadcast-studio.sql`, applied by hand, no foreign keys (project policy):
`account_members."canAdvertise" / "canRiderContent"`, and tables `race_broadcast` (settings, stop, assigned ads and
riders), `studio_ads`, `rider_profiles`, `broadcast_plays` (daily totals).

## 5. Save and Publish

- **Save** changes the draft only. TV screens never read drafts.
- **Publish** validates the item and copies it into `published`. **Unpublish** clears it.
- A saved item that differs from its published copy shows "Changes not published".
- Race settings (switch, break interval, Spotlight, stop) apply as soon as they are saved.
- Every change bumps `rev` on the races it affects and writes an audit row (who, when, what changed). Rider values are
  logged as "changed" without the value, so a profile can later be erased.
- A screen sees `broadcast: { rev, stopped }` in the public race data it already polls, and reloads content only when
  `rev` changes: about 10 s while racing, 30 s otherwise. No redeploy.

### API

`/api/v1/studio/*` (organization in the path, checked on every call), `/api/v1/media/:file`,
`/api/v1/screen/plays`, `/api/v1/public/races/:token/broadcast`. Routes: `server/src/studio/routes.ts`.

## 6. Advertisements and media

| Placement | Name in the UI | Accepts | Recommended size |
|---|---|---|---|
| `TV_HEADER` | Header logo | image | 300×140 |
| `TV_SIDE` | Side | image, text | 600×300 |
| `TV_PARTNER_STRIP` | Bottom strip (Modern only) | image, text | 480×160 |
| `TV_TICKER` | Ticker | text | up to 80 characters |
| `TV_RESULTS_SPONSOR` | Under the podium | image, text | 640×200 |
| `TV_FULLSCREEN` | Full screen | image, video, text | 1920×1080 |

- **Duration** is seconds on screen. **Frequency** is the race's break interval plus an optional minimum interval per
  ad; it applies to full screen only. The other placements rotate continuously.
- Video is full screen only, muted, and cut off by the existing 20 s break cap.
- Each ad becomes one race-scoped campaign for the existing engine. No priority or weight settings.
- In Modern, a side ad replaces the race facts panel, and a bottom strip makes the stage shorter. Preview shows both.

**Limits** (settable on the server): image 1.5 MB (PNG, JPEG, WebP), video 10 MB (MP4 H.264), one rider photo 500 KB,
200 MB per organization, counted from `fileBytes` and `photoBytes`. No SVG. The server checks the file's real type.
The browser resizes and re-encodes images before upload, which also removes location data.

**Storage:** outside the web root, served by the API under `/api/v1/media/`. A file is public only while a published
item uses it; drafts need a short-lived signed address. Deployment needs the folder and a backup.
`public/sw.js` never caches `/api/*`.

## 7. Safety

### Consent

- A rider profile can be published only with consent recorded: who gave it and when.
- Under 18, or birth year empty: guardian consent is required.
- Withdrawing consent unpublishes the profile and deletes the public photo at once.
- Age is never shown for a minor. No ID or passport numbers.
- A legal review is needed before real rider data is published.

### Emergency stop

- One button per race. Removes all ads and rider content; race information stays.
- A server setting `BROADCAST_STUDIO_ENABLED` (default off) switches the whole feature off for everyone.
- A screen that cannot confirm its content for 10 minutes drops it by itself.

### Critical race moments

Side, strip, header, ticker and podium sponsor never cover race data and stay. Full screen and Spotlight are the
interruptions, and are blocked:

| Moment | Full screen | Spotlight |
|---|:-:|:-:|
| Wave running | blocked (as today) | allowed, except the three below |
| 3 min before a scheduled start, until 2 min after GO (may be lengthened) | blocked | blocked |
| Overdue start, up to 30 min | blocked | blocked |
| Final lap, or riders finishing, plus 60 s | blocked | blocked |
| Data stale or offline | blocked | blocked |

There is no override; the three times can only be lengthened. This also fixes two gaps found today: a break can be on air as a wave is about to start, and
Spotlight is not stopped on a final lap or finish.

## 8. Playback history

- The Planner gives a **venue screen link**: the TV link plus a signed key for that race. No device registration.
- Only screens opened with it report, and only full-screen and Spotlight airings, as daily totals.
- Spectators never report. A lost report is not resent, so totals can be low.
- Anyone holding the link can inflate totals, so this is a guide, **not proof for billing and not audience**.
- Without it, the log still shows when each item was published and removed.

## 9. Screens

As approved from the mockups. The Race Planner is the main entry: choose a race, assign rider profiles and
advertisements, set timing and protection, preview, Save. Then Rider Profiles, Advertisements, Activity Log.

## 10. Limitations of this MVP

- Rider Spotlight (Modern layout only) features current category leaders during racing, and the riders chosen in the
  Planner before starts and between waves.
- Spotlight shows photo, biography and achievements. Birth year and gender are not shown on TV.
- Spectator phones show none of this content.
- A race has one organization.
- Publishing is per item: no scheduled publish, history of versions or rollback.

## 11. Done when

An authorized user publishes an image and a ticker line to a race and they appear on TV within a minute; Stop removes
them within a minute; no break airs near a start; another organization sees nothing; with nothing published the TV is
unchanged apart from the protection rules; judging, results and offline use are unaffected.

## 12. Decisions (approved)

Birth year only, with consent; permissions set by hand in the database; Spotlight for leaders and chosen riders;
playback totals and audit log, no analytics; protection 3 min / 2 min / 60 s by default.

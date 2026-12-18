/**
 * What a TV screen receives. The public answer holds only PUBLISHED items of a race whose
 * Studio content is on; the preview holds the drafts, with signed file URLs.
 * Anything stopped, switched off or without valid consent is simply absent.
 */
import {
  consentValid, NO_BROADCAST,
  type Achievement, type AdKind, type BroadcastAd, type BroadcastPayload, type BroadcastRider, type BroadcastStamp, type StudioPlacement,
} from "../../../src/shared/broadcast/studio.js";
import { env } from "../config/env.js";
import type { Db } from "../db/pool.js";
import { mediaUrl, previewUrl } from "./media.js";

export interface AssignedRider {
  riderUuid: string;
  profileId: string;
  selected: boolean;
}

export interface RaceBroadcastRow {
  raceUuid: string;
  accountId: string;
  enabled: boolean;
  stopped: boolean;
  leaders: boolean;
  selected: boolean;
  breakEveryMin: number;
  spotlightEveryMin: number;
  spotlightSec: number;
  guardBeforeMin: number;
  guardAfterMin: number;
  guardFinishSec: number;
  adIds: string[];
  riders: AssignedRider[];
  rev: number;
}

export interface AdRow {
  id: string;
  accountId: string;
  name: string;
  kind: AdKind;
  file: string | null;
  fileBytes: number;
  body: string | null;
  placements: StudioPlacement[];
  durationSec: number;
  minIntervalMin: number | null;
  startsOn: string | null;
  endsOn: string | null;
  published: AdSnapshot | null;
}
export type AdSnapshot = Pick<AdRow, "name" | "kind" | "file" | "body" | "placements" | "durationSec" | "minIntervalMin" | "startsOn" | "endsOn">;

export interface RiderRow {
  id: string;
  accountId: string;
  firstName: string;
  lastName: string;
  birthYear: number | null;
  gender: "female" | "male" | null;
  team: string | null;
  biography: string | null;
  achievements: Achievement[];
  photo: string | null;
  photoBytes: number;
  consentBy: string | null;
  consentGuardian: boolean;
  consentAt: Date | null;
  published: RiderSnapshot | null;
}
export interface RiderSnapshot {
  file: string | null;
  biography: string | null;
  achievements: Achievement[];
}

export const AD_COLUMNS = `id, "accountId", name, kind, file, "fileBytes", body, placements, "durationSec", "minIntervalMin", "startsOn"::text AS "startsOn", "endsOn"::text AS "endsOn", published`;
export const RIDER_COLUMNS = `id, "accountId", "firstName", "lastName", "birthYear", gender, team, biography, achievements, photo, "photoBytes", "consentBy", "consentGuardian", "consentAt", published`;

export const adSnapshot = (a: AdRow): AdSnapshot => ({
  name: a.name, kind: a.kind, file: a.kind === "text" ? null : a.file, body: a.kind === "text" ? a.body : null,
  placements: a.placements, durationSec: a.durationSec, minIntervalMin: a.minIntervalMin, startsOn: a.startsOn, endsOn: a.endsOn,
});
export const riderSnapshot = (r: RiderRow): RiderSnapshot => ({ file: r.photo, biography: r.biography, achievements: r.achievements });

export const raceRow = (d: Db, raceUuid: string, lock = false) =>
  d.one<RaceBroadcastRow>(`SELECT * FROM race_broadcast WHERE "raceUuid" = $1${lock ? " FOR UPDATE" : ""}`, [raceUuid]);

export const settingsOf = (r: RaceBroadcastRow) => ({
  leaders: r.leaders,
  selected: r.selected,
  breakEveryMin: r.breakEveryMin,
  spotlightEveryMin: r.spotlightEveryMin,
  spotlightSec: r.spotlightSec,
  guards: { beforeMin: r.guardBeforeMin, afterGoMin: r.guardAfterMin, finishSec: r.guardFinishSec },
});

/** Content of `row`; `draft` = the Studio preview (current drafts, signed URLs). */
export async function compile(d: Db, row: RaceBroadcastRow, draft: boolean): Promise<BroadcastPayload> {
  const url = (file: string | null) => (file ? (draft ? previewUrl(file) : mediaUrl(file)) : undefined);
  const ads = await d.query<AdRow>(`SELECT ${AD_COLUMNS} FROM studio_ads WHERE "accountId" = $1 AND id = ANY($2::uuid[])`, [row.accountId, row.adIds]);
  const out: BroadcastAd[] = [];
  for (const id of row.adIds) {
    const a = ads.find((x) => x.id === id);
    const s = a && (draft ? adSnapshot(a) : a.published);
    if (!a || !s) continue;
    if (s.kind === "text" ? !s.body : !s.file) continue;
    out.push({
      id, name: s.name, kind: s.kind, src: url(s.file), text: s.body ?? undefined, placements: s.placements,
      durationSec: s.durationSec, minIntervalMin: s.minIntervalMin, startsOn: s.startsOn, endsOn: s.endsOn,
    });
  }
  const profiles = await d.query<RiderRow>(`SELECT ${RIDER_COLUMNS} FROM rider_profiles WHERE "accountId" = $1 AND id = ANY($2::uuid[])`, [row.accountId, row.riders.map((x) => x.profileId)]);
  const riders: BroadcastRider[] = [];
  for (const link of row.riders) {
    const p = profiles.find((x) => x.id === link.profileId);
    const s = p && (draft ? riderSnapshot(p) : p.published);
    // Consent is checked on every read: age and withdrawal count at once, even for a published profile.
    if (!p || !s || !consentValid(p)) continue;
    riders.push({ profileId: p.id, riderUuid: link.riderUuid, selected: link.selected, photoUrl: url(s.file), biography: s.biography ?? undefined, achievements: s.achievements });
  }
  return { rev: row.rev, stopped: row.stopped, settings: settingsOf(row), ads: out, riders };
}

export async function publicPayload(d: Db, raceUuid: string): Promise<BroadcastPayload> {
  const row = env.BROADCAST_STUDIO_ENABLED ? await raceRow(d, raceUuid) : null;
  if (!row) return NO_BROADCAST;
  if (!row.enabled || row.stopped) return { ...NO_BROADCAST, rev: row.rev, stopped: row.stopped };
  return compile(d, row, false);
}

export async function broadcastStamp(d: Db, raceUuid: string): Promise<BroadcastStamp | undefined> {
  if (!env.BROADCAST_STUDIO_ENABLED) return undefined;
  const row = await d.one<{ rev: number; stopped: boolean }>(`SELECT rev, stopped FROM race_broadcast WHERE "raceUuid" = $1`, [raceUuid]);
  return row ?? undefined;
}

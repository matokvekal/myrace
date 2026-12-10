/** Broadcast Studio API (server/src/studio/routes.ts). Every rule is enforced there. */
import { api } from "@/services/live/liveClient";
import type { Achievement, AdKind, BroadcastPayload, Guards, StudioPlacement } from "../../shared/broadcast/studio";
import type { SharedCategory, SharedRace, SharedRider } from "../../shared/race/state";

export interface Org {
  accountId: string;
  name: string;
  canAdvertise: boolean;
  canRiderContent: boolean;
}
export interface RaceItem {
  uuid: string;
  name: string;
  date: string | null;
  location: string | null;
  published: boolean;
  enabled?: boolean;
  stopped?: boolean;
  ads?: number;
  riders?: number;
}
export interface RiderLink {
  riderUuid: string;
  profileId: string;
  selected: boolean;
}
export interface RaceSettings {
  enabled: boolean;
  stopped: boolean;
  leaders: boolean;
  selected: boolean;
  breakEveryMin: number;
  spotlightEveryMin: number;
  spotlightSec: number;
  guards: Guards;
  adIds: string[];
  riders: RiderLink[];
}
export interface RaceState {
  race: Partial<SharedRace>;
  categories: SharedCategory[];
  riders: Partial<SharedRider>[];
}
export interface RaceDetail extends RaceItem {
  broadcast: RaceSettings | null;
  state: RaceState;
  share: { token: string; screenKey: string } | null;
}
export type Status = "draft" | "published" | "changed";
export interface AdFields {
  name: string;
  kind: AdKind;
  body: string | null;
  placements: StudioPlacement[];
  durationSec: number;
  minIntervalMin: number | null;
  startsOn: string | null;
  endsOn: string | null;
}
export interface Ad extends AdFields {
  id: string;
  fileBytes: number;
  fileUrl: string | null;
  status: Status;
  races: string[];
}
export interface RiderFields {
  firstName: string;
  lastName: string;
  birthYear: number | null;
  gender: "female" | "male" | null;
  team: string | null;
  biography: string | null;
  achievements: Achievement[];
}
export interface Rider extends RiderFields {
  id: string;
  photoUrl: string | null;
  consent: { by: string; guardian: boolean; at: string } | null;
  consentValid: boolean;
  status: Status;
  races: string[];
}
export interface ActivityLog {
  changes: { at: string; who: string | null; action: string; race: string | null; raceUuid: string | null; item: string | null; data: Record<string, unknown> | null }[];
  plays: { day: string; race: string | null; raceUuid: string; placement: "break" | "spotlight"; plays: number; seconds: number; item: string | null }[];
}

const at = (org: string, path: string) => `/studio/orgs/${org}${path}`;

export const studio = {
  me: () => api<{ orgs: Org[] }>("GET", "/studio/me"),

  races: (org: string) => api<{ races: RaceItem[]; available: RaceItem[] }>("GET", at(org, "/races")),
  race: (org: string, race: string) => api<RaceDetail>("GET", at(org, `/races/${race}`)),
  saveRace: (org: string, race: string, body: Partial<RaceSettings>) => api("PUT", at(org, `/races/${race}`), body),
  removeRace: (org: string, race: string) => api("DELETE", at(org, `/races/${race}`)),
  preview: (org: string, race: string, body: Partial<RaceSettings>) => api<BroadcastPayload>("POST", at(org, `/races/${race}/preview`), body),

  ads: (org: string) => api<{ ads: Ad[]; usedBytes: number; quotaBytes: number }>("GET", at(org, "/ads")),
  createAd: (org: string, body: AdFields) => api<{ id: string }>("POST", at(org, "/ads"), body),
  saveAd: (org: string, id: string, body: AdFields) => api("PUT", at(org, `/ads/${id}`), body),
  adFile: (org: string, id: string, file: Blob) => api("PUT", at(org, `/ads/${id}/file`), file),
  adRaces: (org: string, id: string, raceUuids: string[]) => api("PUT", at(org, `/ads/${id}/races`), { raceUuids }),
  publishAd: (org: string, id: string, published: boolean) => api("PUT", at(org, `/ads/${id}/publication`), { published }),
  deleteAd: (org: string, id: string) => api("DELETE", at(org, `/ads/${id}`)),

  riders: (org: string) => api<{ riders: Rider[] }>("GET", at(org, "/riders")),
  createRider: (org: string, body: RiderFields) => api<{ id: string }>("POST", at(org, "/riders"), body),
  saveRider: (org: string, id: string, body: RiderFields) => api("PUT", at(org, `/riders/${id}`), body),
  riderPhoto: (org: string, id: string, file: Blob) => api("PUT", at(org, `/riders/${id}/file`), file),
  consent: (org: string, id: string, by: string, guardian: boolean) => api("PUT", at(org, `/riders/${id}/consent`), { by, guardian }),
  withdraw: (org: string, id: string) => api("DELETE", at(org, `/riders/${id}/consent`)),
  publishRider: (org: string, id: string, published: boolean) => api("PUT", at(org, `/riders/${id}/publication`), { published }),
  deleteRider: (org: string, id: string) => api("DELETE", at(org, `/riders/${id}`)),

  log: (org: string) => api<ActivityLog>("GET", at(org, "/log")),
};

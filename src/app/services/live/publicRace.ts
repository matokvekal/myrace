/**
 * Guest access to ONE race through its share link: plain fetches of the public,
 * read-only endpoints (server/src/public/routes.ts). No session, no auth header,
 * no socket, no IndexedDB — a guest never touches management APIs or local data.
 */
import type { SharedCategory, SharedRace, SharedRider } from "../../../shared/race/state";
import type { CategoryApprovalView, ResultsApprovalView } from "../../../shared/race/approval";
import type { BroadcastPayload, BroadcastStamp } from "../../../shared/broadcast/studio";

const API = `${String(import.meta.env.VITE_SERVER_URL ?? "").replace(/\/$/, "")}/api/v1/public`;

export interface PublicPolling {
  open: boolean;
  endsAt: number | null;
  intervalMs: number;
}
export interface PublicRace {
  lastSeq: number;
  serverTime: number;
  polling: PublicPolling;
  race: Partial<SharedRace>;
  categories: SharedCategory[];
  riders: Partial<SharedRider>[];
  /** 0.3.5: valid official approvals only (no judge identity). Missing on an older API. */
  approvals?: CategoryApprovalView[];
  /** 1.2.1: the race-wide approval when VALID (RESULTS OFFICIAL); null/missing = PROVISIONAL. */
  resultsApproval?: ResultsApprovalView | null;
  /** TV Connect is on (full race load only). */
  tvConnect?: boolean;
  /** Broadcast Studio revision, only when the race has Studio content. */
  broadcast?: BroadcastStamp;
}
export interface PublicChanges {
  lastSeq: number;
  serverTime: number;
  polling: PublicPolling;
  unchanged?: boolean;
  full?: boolean;
  race?: Partial<SharedRace>;
  categories?: SharedCategory[];
  riders?: Partial<SharedRider>[];
  approvals?: CategoryApprovalView[];
  resultsApproval?: ResultsApprovalView | null;
  broadcast?: BroadcastStamp;
}

export class PublicApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

async function get<T>(path: string): Promise<T> {
  let r: Response;
  try {
    r = await fetch(API + path, { credentials: "omit", cache: "no-store" });
  } catch {
    throw new PublicApiError(0, "offline", "No connection to the server");
  }
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    throw new PublicApiError(r.status, body?.error?.code ?? "error", body?.error?.message ?? `Request failed (${r.status})`);
  }
  return (await r.json()) as T;
}

const enc = encodeURIComponent;
export const fetchPublicRace = (token: string) => get<PublicRace>(`/races/${enc(token)}`);
export const fetchPublicChanges = (token: string, afterSeq: number) => get<PublicChanges>(`/races/${enc(token)}/changes?afterSeq=${afterSeq}`);
/** 1.2.1: the race's lastSeq only (finished race: notice an approval / amendment cheaply). */
export const fetchPublicSeq = (token: string) => get<{ lastSeq: number; broadcast?: BroadcastStamp }>(`/races/${enc(token)}/seq`);
export const fetchPublicBroadcast = (token: string) => get<BroadcastPayload>(`/races/${enc(token)}/broadcast`);

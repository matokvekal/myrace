/**
 * VISION COLLECT: the wire types and the dataset format, shared by the collector page and the API.
 * Pure TypeScript (no DOM, no Node). Format: docs/vision-collect/VISION-COLLECT-DATASET-SPEC.md.
 */
export const DATASET_SCHEMA = 1;

export const CAMERA_POSITIONS = ["front-left", "front-right", "rear-left", "rear-right"] as const;
export type CameraPosition = (typeof CAMERA_POSITIONS)[number];

/** A camera counts as connected this long after its last heartbeat. */
export const CAMERA_LIVE_MS = 60_000;
export const MAX_FRAME_BYTES = 1_500_000;
/** Two judged crossings closer than this are probably in the same pictures. */
export const AMBIGUITY_MS = 1500;

export type AnnotationStatus = "AUTO_LABELLED" | "VERIFIED" | "AMBIGUOUS" | "CORRECTED" | "REJECTED";

/** One judge-recorded passage, as the read-only feed reports it. Times are server epoch ms. */
export interface CrossingEvent {
  seq: number;
  crossingId: string; // race_events."actionId": the original event
  at: number; // the judge's original crossing time on the server clock, never the arrival time
  bib: number | null;
  riderUuid: string;
  wave: number | null;
  lap: number;
  judgeId: string | null;
  judgeDeviceId: string;
  /** Entered afterwards at an estimated time (RECAP). */
  estimated: boolean;
  /** The server did not trust the judge device's clock. */
  clockSuspect: boolean;
  cancelled: boolean;
}

export interface WaveState {
  heat: number | null;
  status: string | null;
  startTime: string | null;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface RaceState {
  name: string;
  date: string | null;
  finalized: boolean;
  waves: WaveState[];
}

export interface Feed {
  serverTime: number;
  lastSeq: number;
  more: boolean;
  crossings: CrossingEvent[];
  /** crossingIds undone by events in this page. */
  cancelled: string[];
  race: RaceState;
}

export interface FrameRef { frameId: string; offsetMs: number }

/** Why a crossing has fewer pictures than asked for. "expired": they left the buffer before the event arrived. */
export type MissReason = "expired" | "not_capturing" | "partial";

export interface ObservationUpload {
  crossingId: string;
  frames: FrameRef[];
  missingBefore: number;
  missingAfter: number;
  reason: MissReason | null;
  clockOffsetMs: number;
  clockRttMs: number;
}

export type GapReason = "hidden" | "camera_lost" | "storage_full" | "evicted" | "interrupted";
export interface Gap { id: string; from: number; to: number; reason: GapReason }

export interface CameraStats {
  framesCaptured?: number;
  framesExpected?: number;
  localMb?: number;
  freeMb?: number | null;
  pendingUploads?: number;
  /** Refused by the server and still on the phone. */
  failed?: number;
  uploadedBytes?: number;
  crossings?: number;
  battery?: number | null;
  clockRttMs?: number;
  phase?: string;
  /** Capture settings in use: later tools need them to read a sequence. */
  intervalMs?: number;
  maxWidth?: number;
  quality?: number;
  framesBefore?: number;
  framesAfter?: number;
  bufferSec?: number;
}

/**
 * What a later identification system may know about the race: who could be crossing and every passage judged. No names.
 * `riderKey` is the race's internal rider id: the same rider across laps and bib corrections, nothing about the person.
 */
export interface RaceContext {
  minLapSeconds: number | null;
  categories: { name: string; wave: number | null; laps: number | null; startTime: string | null; startedAt: number | null; finishedAt: number | null }[];
  riders: { riderKey: string; bib: number | null; category: string; wave: number | null; status: string | null; lapsCompleted: number }[];
}

/** The label status of one crossing. `VERIFIED` is reserved for a later annotation tool: nothing here sets it. */
export function annotationStatus(x: {
  cancelled: boolean;
  originalBib: number | null;
  currentBib: number | null;
  estimated: boolean;
  clockSuspect: boolean;
  /** Other judged crossings within AMBIGUITY_MS of this one. */
  neighbours: number;
}): AnnotationStatus {
  if (x.cancelled) return "REJECTED";
  if (x.originalBib !== x.currentBib) return "CORRECTED";
  if (x.currentBib === null || x.estimated || x.clockSuspect || x.neighbours > 0) return "AMBIGUOUS";
  return "AUTO_LABELLED";
}

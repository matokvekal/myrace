/**
 * Capture and OCR are separate. Capture hands timestamped frames to a strategy; the strategy decides what OCR
 * works on next, possibly long after the frame was taken. Pure types: the same strategy code runs on the live
 * camera and in the offline replay.
 */
import type { Box, OcrRead } from "../recognition/engine";

/** Small grayscale copy of the scanning zone, for motion and sharpness. */
export interface Thumb { data: Uint8Array; w: number; h: number }

export interface Captured {
  seq: number;
  /** Time the picture was TAKEN. Delayed recognition never replaces it. */
  tMs: number;
  thumb: Thumb;
}

export type Job =
  /** Detector plus recognizer on the whole zone. */
  | { kind: "full"; frame: Captured }
  | { kind: "detect"; frame: Captured }
  | { kind: "read"; frame: Captured; boxes: Box[] };

export interface JobResult {
  /** Text boxes found (full and detect jobs). */
  boxes: Box[];
  /** Reads (full and read jobs). */
  reads: OcrRead[];
}

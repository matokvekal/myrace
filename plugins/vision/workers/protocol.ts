import type { Box, FrameResult } from "../recognition/engine";
import type { PaddleConfig } from "../recognition/paddleEngine";
import type { Job } from "../pipeline/types";

export type ToWorker = { type: "init"; config: PaddleConfig } | { type: "frame"; id: number; zone: ImageBitmap; op: Job["kind"]; boxes?: Box[] };

export type FromWorker =
  | { type: "ready"; backend: string; loadMs: number }
  | { type: "result"; id: number; result: FrameResult }
  | { type: "error"; id: number | null; message: string };

/** Rider and bicycle detection (YOLOX) in its own worker, so it never waits for, or delays, the OCR worker. */
import type { Box } from "../recognition/engine";
import { createObjectDetector } from "../recognition/objectDetector";

type Det = Box & { score: number };
export type ObjectsIn = { type: "init"; assetsUrl: string; model: "yolox-nano" | "yolox-tiny"; version?: string | null } | { type: "frame"; id: number; picture: ImageBitmap };
export type ObjectsOut =
  | { type: "ready"; loadMs: number; load: import("./protocol").LoadReport }
  | { type: "result"; id: number; riders: Det[]; bikes: Det[]; ms: number }
  | { type: "error"; id: number | null; message: string };

let detector: Awaited<ReturnType<typeof createObjectDetector>> | null = null;
const post = (m: ObjectsOut) => (self as unknown as Worker).postMessage(m);
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

self.onmessage = async ({ data }: MessageEvent<ObjectsIn>) => {
  if (data.type === "init") {
    try {
      const t = performance.now();
      detector = await createObjectDetector(data.assetsUrl, data.model, 2, data.version ?? null);
      post({ type: "ready", loadMs: performance.now() - t, load: detector.load });
    } catch (e) {
      post({ type: "error", id: null, message: text(e) });
    }
    return;
  }
  try {
    if (!detector) throw new Error("detector not ready");
    const r = await detector.detect(data.picture);
    post({ type: "result", id: data.id, riders: r.riders, bikes: r.bikes, ms: r.ms });
  } catch (e) {
    post({ type: "error", id: data.id, message: text(e) });
  } finally {
    data.picture.close();
  }
};

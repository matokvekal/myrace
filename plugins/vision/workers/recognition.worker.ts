/** AI work stays off the UI thread. One frame at a time: the client never sends the next before this answers. */
import type { RecognitionEngine } from "../recognition/engine";
import { createPaddleEngine } from "../recognition/paddleEngine";
import type { FromWorker, ToWorker } from "./protocol";

let engine: RecognitionEngine | null = null;
const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m);
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === "init") {
    try {
      const t = performance.now();
      engine = await createPaddleEngine(data.config);
      post({ type: "ready", backend: engine.backend, loadMs: performance.now() - t });
    } catch (e) {
      post({ type: "error", id: null, message: text(e) });
    }
    return;
  }
  try {
    if (!engine) throw new Error("engine not ready");
    let result;
    if (data.op === "detect") {
      const d = await engine.detect(data.zone);
      result = { reads: [], detMs: d.ms, recMs: 0, boxes: d.found.length, found: d.found };
    } else if (data.op === "read") {
      const r = await engine.read(data.zone, data.boxes ?? []);
      result = { reads: r.reads, detMs: 0, recMs: r.ms, boxes: r.reads.length, found: data.boxes ?? [] };
    } else result = await engine.recognize(data.zone);
    post({ type: "result", id: data.id, result });
  } catch (e) {
    post({ type: "error", id: data.id, message: text(e) });
  } finally {
    data.zone.close(); // GPU-backed memory: release now, not at garbage collection
  }
};

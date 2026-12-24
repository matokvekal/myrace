/**
 * Main-thread side of the worker. Never queues: while a job is in flight `busy` is true (queues belong to the
 * frame strategy). A worker that stops answering is terminated. With backend "auto", WebGPU has to prove itself
 * on a warm-up frame first and WASM takes over if it fails then or later.
 */
import type { Box, FrameResult } from "../recognition/engine";
import type { PaddleConfig } from "../recognition/paddleEngine";
import type { Job } from "../pipeline/types";
import type { FromWorker, LoadReport, ToWorker } from "./protocol";

export interface Recognizer {
  readonly backend: string;
  readonly loadMs: number;
  readonly load: LoadReport | null;
  readonly busy: boolean;
  /** Takes ownership of the bitmap. */
  run(zone: ImageBitmap, op?: Job["kind"], boxes?: Box[]): Promise<FrameResult>;
  stop(): void;
}

export interface Timeouts { initMs: number; frameMs: number }
const TIMEOUTS: Timeouts = { initMs: 120_000, frameMs: 15_000 };

function startWorker(config: PaddleConfig, t: Timeouts, onStart: (stop: () => void) => void): Promise<Recognizer> {
  const worker = new Worker(new URL("./recognition.worker.ts", import.meta.url), { type: "module" });
  const send = (m: ToWorker, transfer: Transferable[] = []) => worker.postMessage(m, transfer);
  let pending: { id: number; resolve(r: FrameResult): void; reject(e: Error): void; timer: number } | null = null;
  let nextId = 0;
  let dead = false;
  const fail = (e: Error) => {
    if (pending) clearTimeout(pending.timer);
    pending?.reject(e);
    pending = null;
  };

  return new Promise((resolve, reject) => {
    const initTimer = setTimeout(() => {
      reject(new Error(`the recognition models did not start in ${t.initMs / 1000} s`));
      stop();
    }, t.initMs);
    const stop = () => {
      dead = true;
      clearTimeout(initTimer);
      worker.terminate();
      fail(new Error("recognizer stopped"));
      reject(new Error("recognizer stopped")); // no effect once ready
    };
    onStart(stop);
    worker.onerror = (e) => {
      const error = new Error(e.message || "worker failed");
      reject(error);
      fail(error);
      stop();
    };
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === "ready") {
        clearTimeout(initTimer);
        resolve({
          backend: data.backend,
          loadMs: data.loadMs,
          load: data.load ?? null,
          get busy() { return !!pending; },
          run(zone, op = "full", boxes) {
            if (dead || pending) {
              zone.close();
              return Promise.reject(new Error(dead ? "recognizer stopped" : "recognizer busy"));
            }
            return new Promise((res, rej) => {
              const id = ++nextId;
              const timer = setTimeout(() => {
                fail(new Error(`no answer from the recognition worker in ${t.frameMs} ms`));
                stop();
              }, t.frameMs) as unknown as number;
              pending = { id, resolve: res, reject: rej, timer };
              send({ type: "frame", id, zone, op, boxes }, [zone]);
            });
          },
          stop,
        });
      } else if (data.type === "result") {
        if (pending?.id !== data.id) return;
        clearTimeout(pending.timer);
        pending.resolve(data.result);
        pending = null;
      } else if (data.id === null) {
        reject(new Error(data.message));
        stop();
      } else if (pending?.id === data.id) {
        fail(new Error(data.message));
      }
    };
    send({ type: "init", config });
  });
}

/** A frame with a number on it, so both models run once. */
function warmupFrame(): ImageBitmap {
  const c = new OffscreenCanvas(1536, 320);
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#000";
  g.font = "bold 90px Arial";
  g.fillText("123", 700, 190);
  return c.transferToImageBitmap();
}

/** `onStart` receives a stop function at once, so loading can be cancelled. */
export async function startRecognizer(config: PaddleConfig, onStart: (stop: () => void) => void = () => {}, t: Timeouts = TIMEOUTS): Promise<Recognizer> {
  if (config.backend !== "auto") return startWorker(config, t, onStart);
  let current: Recognizer | null = null;
  let stopped = false;
  let cancel = () => {};
  let note = "";
  const track = (stop: () => void) => (cancel = stop);
  onStart(() => { stopped = true; cancel(); current?.stop(); });
  const wasm = async (why: string) => {
    if (stopped) throw new Error("recognizer stopped");
    note = ` (webgpu failed: ${why})`;
    return startWorker({ ...config, backend: "wasm" }, t, track);
  };
  try {
    current = await startWorker({ ...config, backend: "webgpu" }, { ...t, initMs: Math.min(t.initMs, 30_000) }, track);
    await current.run(warmupFrame());
  } catch (e) {
    current?.stop();
    current = await wasm((e as Error).message);
  }
  let switching = false;
  return {
    get backend() { return current!.backend + note; },
    get loadMs() { return current!.loadMs; },
    get load() { return current!.load; },
    get busy() { return switching || current!.busy; },
    async run(zone, op, boxes) {
      try {
        return await current!.run(zone, op, boxes);
      } catch (e) {
        // A GPU that hangs or breaks mid-session: this frame is lost, the next ones use WASM.
        if (!stopped && !switching && current!.backend.startsWith("webgpu")) {
          switching = true;
          current!.stop();
          try {
            current = await wasm((e as Error).message);
          } finally {
            switching = false;
          }
        }
        throw e;
      }
    },
    stop() { stopped = true; current?.stop(); },
  };
}

/**
 * Main-thread side of the worker. Never queues: while a frame is in flight `busy` is true and the caller
 * drops newer frames. A worker that stops answering is terminated and reported as failed.
 */
import type { FrameResult } from "../recognition/engine";
import type { PaddleConfig } from "../recognition/paddleEngine";
import type { FromWorker, ToWorker } from "./protocol";

export interface Recognizer {
  readonly backend: string;
  readonly loadMs: number;
  readonly busy: boolean;
  recognize(zone: ImageBitmap): Promise<FrameResult>;
  stop(): void;
}

export function startRecognizer(config: PaddleConfig, timeoutMs = 15_000): Promise<Recognizer> {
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
  const stop = () => {
    dead = true;
    worker.terminate();
    fail(new Error("recognizer stopped"));
  };

  return new Promise((resolve, reject) => {
    worker.onerror = (e) => {
      const error = new Error(e.message || "worker failed");
      reject(error);
      fail(error);
      stop();
    };
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === "ready") {
        resolve({
          backend: data.backend,
          loadMs: data.loadMs,
          get busy() { return !!pending; },
          recognize(zone) {
            if (dead || pending) {
              zone.close();
              return Promise.reject(new Error(dead ? "recognizer stopped" : "recognizer busy"));
            }
            return new Promise((res, rej) => {
              const id = ++nextId;
              const timer = setTimeout(() => {
                fail(new Error(`no answer from the recognition worker in ${timeoutMs} ms`));
                stop();
              }, timeoutMs) as unknown as number;
              pending = { id, resolve: res, reject: rej, timer };
              send({ type: "frame", id, zone }, [zone]);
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

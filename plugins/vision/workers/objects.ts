/** Main-thread side of the object worker. One picture at a time; a busy detector means the caller skips the frame. */
import type { Box } from "../recognition/engine";
import type { ObjectsIn, ObjectsOut } from "./objects.worker";
import type { LoadReport } from "./protocol";

export type Det = Box & { score: number };
export interface ObjectResult { riders: Det[]; bikes: Det[]; ms: number }
export interface ObjectClient {
  readonly loadMs: number;
  readonly load: LoadReport;
  readonly busy: boolean;
  /** Takes ownership of the bitmap. Rejects when busy. */
  run(picture: ImageBitmap): Promise<ObjectResult>;
  stop(): void;
}

export function startObjects(assetsUrl: string, model: "yolox-nano" | "yolox-tiny", onStart: (stop: () => void) => void = () => {}, version: string | null = null): Promise<ObjectClient> {
  const worker = new Worker(new URL("./objects.worker.ts", import.meta.url), { type: "module" });
  let pending: { id: number; resolve(r: ObjectResult): void; reject(e: Error): void; timer: number } | null = null;
  let id = 0, dead = false;
  const send = (m: ObjectsIn, t: Transferable[] = []) => worker.postMessage(m, t);
  return new Promise((resolve, reject) => {
    const stop = () => {
      dead = true;
      worker.terminate();
      if (pending) { clearTimeout(pending.timer); pending.reject(new Error("detector stopped")); pending = null; }
      reject(new Error("detector stopped"));
    };
    onStart(stop);
    const initTimer = setTimeout(() => { reject(new Error("the rider detector did not start in 120 s")); stop(); }, 120_000);
    worker.onerror = (e) => { reject(new Error(e.message || "detector worker failed")); stop(); };
    worker.onmessage = ({ data }: MessageEvent<ObjectsOut>) => {
      if (data.type === "ready") {
        clearTimeout(initTimer);
        resolve({
          loadMs: data.loadMs,
          load: data.load,
          get busy() { return !!pending; },
          run(picture) {
            if (dead || pending) { picture.close(); return Promise.reject(new Error(dead ? "detector stopped" : "detector busy")); }
            return new Promise((res, rej) => {
              const mine = ++id;
              const timer = setTimeout(() => { pending = null; rej(new Error("no answer from the detector in 15 s")); stop(); }, 15_000) as unknown as number;
              pending = { id: mine, resolve: res, reject: rej, timer };
              send({ type: "frame", id: mine, picture }, [picture]);
            });
          },
          stop,
        });
      } else if (data.type === "result") {
        if (pending?.id !== data.id) return;
        clearTimeout(pending.timer);
        const p = pending; pending = null;
        p.resolve({ riders: data.riders, bikes: data.bikes, ms: data.ms });
      } else if (data.id === null) {
        reject(new Error(data.message)); stop();
      } else if (pending?.id === data.id) {
        clearTimeout(pending.timer);
        const p = pending; pending = null;
        p.reject(new Error(data.message));
      }
    };
    send({ type: "init", assetsUrl, model, version });
  });
}

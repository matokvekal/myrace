/** PP-OCR detector + recognizer on ONNX Runtime Web (WebGPU or WASM). Runs inside the worker only. */
import { ctcDecode } from "./ctc";
import { dbBoxes, type DbOptions } from "./dbPostprocess";
import type { FrameResult, OcrRead, RecognitionEngine } from "./engine";
import { detectorSize, toTensorData } from "./tensors";
import { MODEL_SETS, type ModelSetId } from "./models";

type Ort = typeof import("onnxruntime-web/wasm");

export interface PaddleConfig {
  /** URL folder that holds models/ and ort/. */
  assetsUrl: string;
  modelSet: ModelSetId;
  backend: "auto" | "wasm" | "webgpu";
  detMaxSide: number;
  maxBoxes: number;
}

const CACHE = "vision-models-v1";
const REC_HEIGHT = 48;

/** Downloaded once, then served from the Cache API (when the page is a secure context). */
async function load(url: string): Promise<ArrayBuffer> {
  const cache = "caches" in self ? await caches.open(CACHE).catch(() => null) : null;
  const hit = await cache?.match(url);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Model not found (${res.status}): ${url}. Run "npm run assets" in plugins/vision.`);
  await cache?.put(url, res.clone()).catch(() => undefined);
  return res.arrayBuffer();
}

export async function createPaddleEngine(cfg: PaddleConfig): Promise<RecognitionEngine> {
  const set = MODEL_SETS[cfg.modelSet];
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  const hasGpu = !!(await gpu?.requestAdapter().catch(() => null));
  if (cfg.backend === "webgpu" && !hasGpu) throw new Error("WebGPU is not available in this browser");
  const backend = cfg.backend === "auto" ? (hasGpu ? "webgpu" : "wasm") : cfg.backend;
  const ort = (backend === "webgpu" ? await import("onnxruntime-web/webgpu") : await import("onnxruntime-web/wasm")) as unknown as Ort;
  ort.env.wasm.wasmPaths = `${cfg.assetsUrl}ort/`;
  // Threads need cross-origin isolation (COOP/COEP). Without it ONNX Runtime stays single-threaded.
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

  const session = async (name: string) =>
    ort.InferenceSession.create(await load(`${cfg.assetsUrl}models/${name}/inference.onnx`), { executionProviders: [backend], logSeverityLevel: 3 });
  const det = await session(set.det.name);
  const rec = await session(set.rec.name);
  const dict = JSON.parse(new TextDecoder().decode(await load(`${cfg.assetsUrl}models/${set.rec.name}/dict.json`))) as string[];
  const dbOptions: DbOptions = { ...set.det.db, minSize: 4 };

  const canvas = new OffscreenCanvas(32, 32);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const pixels = (src: ImageBitmap, sx: number, sy: number, sw: number, sh: number, w: number, h: number) => {
    canvas.width = w;
    canvas.height = h;
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  };

  return {
    backend: `${backend}${backend === "wasm" ? ` x${ort.env.wasm.numThreads}` : ""}`,

    async recognize(zone: ImageBitmap): Promise<FrameResult> {
      const t0 = performance.now();
      const size = detectorSize(zone.width, zone.height, cfg.detMaxSide);
      const data = toTensorData(pixels(zone, 0, 0, zone.width, zone.height, size.width, size.height), size.width, size.height, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]);
      const detOut = await det.run({ [det.inputNames[0]!]: new ort.Tensor("float32", data, [1, 3, size.height, size.width]) });
      const map = detOut[det.outputNames[0]!]!;
      const found = dbBoxes(map.data as Float32Array, size.width, size.height, dbOptions);
      map.dispose?.();
      const t1 = performance.now();

      // A bib is compact: drop long banner lines, then read the largest candidates first.
      const candidates = found
        .filter((b) => b.w / b.h >= 0.4 && b.w / b.h <= 5)
        .sort((a, b) => b.w * b.h - a.w * a.h)
        .slice(0, cfg.maxBoxes);
      const reads: OcrRead[] = [];
      for (const b of candidates) {
        const box = { x: b.x / size.width, y: b.y / size.height, w: b.w / size.width, h: b.h / size.height };
        // Crop from the zone at full resolution, not from the downscaled detector input.
        const sx = box.x * zone.width, sy = box.y * zone.height, sw = box.w * zone.width, sh = box.h * zone.height;
        const width = Math.min(320, Math.max(16, Math.ceil((REC_HEIGHT * sw) / sh)));
        // Fixed tensor width: a new width per box would recompile WebGPU shaders on every frame.
        const input = toTensorData(pixels(zone, sx, sy, sw, sh, width, REC_HEIGHT), width, REC_HEIGHT, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5], 320);
        const out = await rec.run({ [rec.inputNames[0]!]: new ort.Tensor("float32", input, [1, 3, REC_HEIGHT, 320]) });
        const logits = out[rec.outputNames[0]!]!;
        const [, steps, classes] = logits.dims as [number, number, number];
        const { text, confidence } = ctcDecode(logits.data as Float32Array, steps, classes, dict);
        logits.dispose?.();
        if (text) reads.push({ text, confidence, box });
      }
      return { reads, detMs: t1 - t0, recMs: performance.now() - t1, boxes: found.length };
    },

    async dispose() {
      await det.release();
      await rec.release();
    },
  };
}

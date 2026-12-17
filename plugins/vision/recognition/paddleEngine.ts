/** PP-OCR detector + recognizer on ONNX Runtime Web (WebGPU or WASM). Runs inside the worker only. */
import { ctcDecode } from "./ctc";
import { dbBoxes, type DbOptions } from "./dbPostprocess";
import type { Box, FrameResult, OcrRead, RecognitionEngine } from "./engine";
import { detectorSize, toGrayTensor, toTensorData } from "./tensors";
import { MODEL_SETS, type ModelSetId, type RecModel } from "./models";

type Ort = typeof import("onnxruntime-web/wasm");

export interface PaddleConfig {
  /** URL folder that holds models/ and ort/. */
  assetsUrl: string;
  modelSet: ModelSetId;
  backend: "auto" | "wasm" | "webgpu";
  detMaxSide: number;
  maxBoxes: number;
  /** "digits" reads each crop with only digits allowed. */
  charset?: "full" | "digits";
  /** WASM threads (measurements only); default: up to 4 when the page is isolated. */
  threads?: number;
  /** Strategy F experiments: loosen the text detector's thresholds. */
  db?: Partial<DbOptions>;
  /** Strategy F plate localisation in front of the recogniser (worker applies it). */
  localizer?: "off" | "tiles" | "tiles-tilt";
}

const CACHE = "vision-models-v2";
const REC_HEIGHT = 48;

/** Downloaded once, then served from the Cache API (when the page is a secure context). */
async function load(url: string): Promise<ArrayBuffer> {
  const cache = "caches" in self ? await caches.open(CACHE).catch(() => null) : null;
  const hit = await cache?.match(url);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(url);
  // A dev or SPA server answers a missing file with its HTML page and status 200: never keep that.
  if (!res.ok || res.headers.get("content-type")?.includes("text/html")) {
    throw new Error(`Model not found (${res.status}): ${url}. Run "npm run assets" in plugins/vision.`);
  }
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
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(cfg.threads ?? 4, navigator.hardwareConcurrency || 1) : 1;

  const session = async (name: string) =>
    ort.InferenceSession.create(await load(`${cfg.assetsUrl}models/${name}/inference.onnx`), { executionProviders: [backend], logSeverityLevel: 3 });
  const det = await session(set.det.name);
  const rec = await session(set.rec.name);
  const dict = JSON.parse(new TextDecoder().decode(await load(`${cfg.assetsUrl}models/${set.rec.name}/dict.json`))) as string[];
  const dbOptions: DbOptions = { ...set.det.db, minSize: 4, ...cfg.db };

  const gray = (set.rec as RecModel).gray;
  const canvas = new OffscreenCanvas(32, 32);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  // Resizing a canvas resets its context, so the smoothing quality has to be set after it.
  const pixels = (src: ImageBitmap, sx: number, sy: number, sw: number, sh: number, w: number, h: number, quality: ImageSmoothingQuality = "low") => {
    canvas.width = w;
    canvas.height = h;
    ctx.imageSmoothingQuality = quality;
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  };

  async function detect(zone: ImageBitmap) {
    const t0 = performance.now();
    const size = detectorSize(zone.width, zone.height, cfg.detMaxSide);
    const data = toTensorData(pixels(zone, 0, 0, zone.width, zone.height, size.width, size.height, "low"), size.width, size.height, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]);
    const detOut = await det.run({ [det.inputNames[0]!]: new ort.Tensor("float32", data, [1, 3, size.height, size.width]) });
    const map = detOut[det.outputNames[0]!]!;
    const all = dbBoxes(map.data as Float32Array, size.width, size.height, dbOptions);
    map.dispose?.();
    // A bib is compact: drop long banner lines, then read the largest candidates first.
    const found = all
      .filter((b) => b.w / b.h >= 0.4 && b.w / b.h <= 5)
      .sort((a, b) => b.w * b.h - a.w * a.h)
      .slice(0, cfg.maxBoxes)
      .map((b) => ({ x: b.x / size.width, y: b.y / size.height, w: b.w / size.width, h: b.h / size.height }));
    return { found, ms: performance.now() - t0 };
  }

  async function read(zone: ImageBitmap, boxes: Box[]) {
    const t0 = performance.now();
    const reads: OcrRead[] = [];
    for (const box of boxes) {
      // Crop from the zone at full resolution, not from the downscaled detector input.
      const sx = box.x * zone.width, sy = box.y * zone.height, sw = box.w * zone.width, sh = box.h * zone.height;
      const [height, fullWidth, channels] = gray ? [gray.height, gray.width, 1] : [REC_HEIGHT, 320, 3];
      const width = Math.min(fullWidth, Math.max(16, Math.ceil((height * sw) / sh)));
      // Fixed tensor width: a new width per box would recompile WebGPU shaders on every frame.
      const rgba = pixels(zone, sx, sy, sw, sh, width, height, gray ? "high" : "low");
      const input = gray ? toGrayTensor(rgba, width, height, fullWidth) : toTensorData(rgba, width, height, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5], fullWidth);
      const out = await rec.run({ [rec.inputNames[0]!]: new ort.Tensor("float32", input, [1, channels, height, fullWidth]) });
      const logits = out[rec.outputNames[0]!]!;
      const [, steps, classes] = logits.dims as [number, number, number];
      const probs = logits.data as Float32Array;
      const full = ctcDecode(probs, steps, classes, dict);
      const digits = ctcDecode(probs, steps, classes, dict, true);
      logits.dispose?.();
      const shown = cfg.charset === "digits" ? digits : full;
      reads.push({ ...shown, box, digits: digits.text, digitsConfidence: digits.confidence });
    }
    return { reads, ms: performance.now() - t0 };
  }

  return {
    backend: `${backend}${backend === "wasm" ? ` x${ort.env.wasm.numThreads}` : ""}`,
    detect,
    read,

    async recognize(zone: ImageBitmap): Promise<FrameResult> {
      const d = await detect(zone);
      const r = await read(zone, d.found);
      return { reads: r.reads.filter((x) => x.text), detMs: d.ms, recMs: r.ms, boxes: d.found.length, found: d.found };
    },

    async dispose() {
      await det.release();
      await rec.release();
    },
  };
}

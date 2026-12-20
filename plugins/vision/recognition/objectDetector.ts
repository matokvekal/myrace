/** YOLOX (Apache-2.0, COCO) on ONNX Runtime Web: riders and bicycles in a whole picture. */
import { RIDER_INPUT, riderBoxes } from "./riderDetect";
import { emptyStats, loadAsset, runtimeBlobUrl } from "./assetCache";

export async function createObjectDetector(assetsUrl: string, model: "yolox-nano" | "yolox-tiny", threads = 4, version: string | null = null) {
  const t0 = performance.now();
  const stats = emptyStats();
  const ort = await import("onnxruntime-web/wasm");
  ort.env.wasm.wasmPaths = `${assetsUrl}ort/`;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? threads : 1;
  const wasm = await runtimeBlobUrl(assetsUrl, version, "ort/ort-wasm-simd-threaded.wasm", stats);
  if (wasm) ort.env.wasm.wasmPaths = { mjs: `${assetsUrl}ort/ort-wasm-simd-threaded.mjs`, wasm };
  const session = await ort.InferenceSession.create(await loadAsset(assetsUrl, version, `models/${model}/inference.onnx`, stats), { executionProviders: ["wasm"], logSeverityLevel: 3 });
  const load = { ...stats, initMs: performance.now() - t0 - stats.downloadMs };
  const canvas = new OffscreenCanvas(RIDER_INPUT, RIDER_INPUT);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

  return {
    load,
    async detect(picture: ImageBitmap) {
      const t0 = performance.now();
      const scale = Math.min(RIDER_INPUT / picture.width, RIDER_INPUT / picture.height);
      ctx.fillStyle = "rgb(114,114,114)";
      ctx.fillRect(0, 0, RIDER_INPUT, RIDER_INPUT);
      ctx.drawImage(picture, 0, 0, Math.round(picture.width * scale), Math.round(picture.height * scale));
      const rgba = ctx.getImageData(0, 0, RIDER_INPUT, RIDER_INPUT).data;
      const n = RIDER_INPUT * RIDER_INPUT;
      const data = new Float32Array(3 * n); // BGR, 0..255, as the exported model expects
      for (let i = 0; i < n; i++) {
        data[i] = rgba[i * 4 + 2]!;
        data[n + i] = rgba[i * 4 + 1]!;
        data[2 * n + i] = rgba[i * 4]!;
      }
      const out = await session.run({ [session.inputNames[0]!]: new ort.Tensor("float32", data, [1, 3, RIDER_INPUT, RIDER_INPUT]) });
      const tensor = out[session.outputNames[0]!]!;
      const raw = tensor.data as Float32Array;
      const of = (cls: number, min: number) => riderBoxes(raw, scale, picture.width, picture.height, min, 0.55, cls);
      const result = { riders: of(0, 0.35), bikes: of(1, 0.25), ms: performance.now() - t0 };
      tensor.dispose?.();
      return result;
    },
    dispose: () => session.release(),
  };
}

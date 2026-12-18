/**
 * Recognizers alone, on number crops: the same engine code the pipeline uses, one crop per call.
 * Accuracy and speed are separate calls, so timing is never taken from the accuracy pass.
 */
import { createPaddleEngine } from "../recognition/paddleEngine";
import { MODEL_SETS, type ModelSetId } from "../recognition/models";

const WHOLE = [{ x: 0, y: 0, w: 1, h: 1 }];

const bitmaps = (pngs: string[]) => Promise.all(pngs.map((b64) => createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: "image/png" }))));

const open = (modelSet: ModelSetId, threads?: number) =>
  createPaddleEngine({ assetsUrl: new URL(import.meta.env.BASE_URL, location.href).href, modelSet, backend: "wasm", detMaxSide: 960, maxBoxes: 12, threads });

async function accuracy(modelSet: ModelSetId, pngs: string[]) {
  const engine = await open(modelSet);
  const out = [];
  for (const image of await bitmaps(pngs)) {
    const r = (await engine.read(image, WHOLE)).reads[0]!;
    out.push({ text: r.text, confidence: r.confidence, digits: r.digits!, digitsConfidence: r.digitsConfidence! });
    image.close();
  }
  await engine.dispose();
  return out;
}

async function speed(modelSet: ModelSetId, threads: number, pngs: string[], runs: number) {
  const engine = await open(modelSet, threads);
  const images = await bitmaps(pngs);
  for (let i = 0; i < 20; i++) await engine.read(images[i % images.length]!, WHOLE); // warm-up, not counted
  const ms: number[] = [];
  for (let i = 0; i < runs; i++) ms.push((await engine.read(images[i % images.length]!, WHOLE)).ms);
  const backend = engine.backend;
  await engine.dispose();
  images.forEach((b) => b.close());
  ms.sort((a, b) => a - b);
  return { backend, label: MODEL_SETS[modelSet].label, median: ms[Math.floor(runs / 2)]!, p95: ms[Math.floor(runs * 0.95)]! };
}

Object.assign(window, { visionAccuracy: accuracy, visionSpeed: speed });
document.body.dataset.ready = "true";

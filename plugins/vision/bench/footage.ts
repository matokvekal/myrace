/**
 * Raw model output on real frames, recorded once. Nothing is decided here: tracking, strategies, crossings and
 * scoring replay these records offline (bench/real.ts).
 */
import { tyreEdge } from "../crossing/wheel";
import { createObjectDetector } from "../recognition/objectDetector";
import { createPaddleEngine } from "../recognition/paddleEngine";
import type { ModelSetId } from "../recognition/models";
import { NO_FUNCTIONS, readPlates, type LocalizerOptions } from "../recognition/plateLocalizer";

const assetsUrl = () => new URL(import.meta.env.BASE_URL, location.href).href;
const bitmap = (b64: string) => createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: "image/jpeg" }));

let ocr: Awaited<ReturnType<typeof createPaddleEngine>> | null = null;
let second: Awaited<ReturnType<typeof createPaddleEngine>> | null = null;
let objects: Awaited<ReturnType<typeof createObjectDetector>> | null = null;
const small = new OffscreenCanvas(384, 81);
const smallContext = small.getContext("2d", { willReadFrequently: true })!;

Object.assign(window, {
  async openOcr(modelSet: ModelSetId, detMaxSide: number) {
    ocr = await createPaddleEngine({ assetsUrl: assetsUrl(), modelSet, backend: "wasm", detMaxSide, maxBoxes: 24 });
  },
  /** Strategy F: loosened detector thresholds, optionally a second recogniser for uncertain boxes. */
  async openOcrF(modelSet: ModelSetId, detMaxSide: number, db: Record<string, number> | null, alt: ModelSetId | null) {
    ocr = await createPaddleEngine({ assetsUrl: assetsUrl(), modelSet, backend: "wasm", detMaxSide, maxBoxes: 40, db: db ?? undefined });
    second = alt ? await createPaddleEngine({ assetsUrl: assetsUrl(), modelSet: alt, backend: "wasm", detMaxSide, maxBoxes: 24 }) : null;
  },
  async readFrameF(jpeg: string, options: Partial<LocalizerOptions>) {
    const zone = await bitmap(jpeg);
    const out = await readPlates(ocr!, zone, { ...NO_FUNCTIONS, ...options }, second ?? undefined);
    zone.close();
    return out;
  },
  async openObjects(model: "yolox-nano" | "yolox-tiny") {
    objects = await createObjectDetector(assetsUrl(), model);
  },
  /** Text boxes and reads on one region of one frame, plus the motion thumbnail the strategies use. */
  async readFrame(jpeg: string, fOptions?: Partial<LocalizerOptions>) {
    const zone = await bitmap(jpeg);
    const h = Math.max(1, Math.round((384 * zone.height) / zone.width));
    small.height = h;
    smallContext.drawImage(zone, 0, 0, 384, h);
    const rgba = smallContext.getImageData(0, 0, 384, h).data;
    let gray = "";
    for (let p = 0; p < rgba.length; p += 4) gray += String.fromCharCode((rgba[p]! * 3 + rgba[p + 1]! * 6 + rgba[p + 2]!) / 10);
    if (fOptions) {
      // Strategy F: several views of the band; the reads keep a note of the view that produced them.
      const f = await readPlates(ocr!, zone, { ...NO_FUNCTIONS, ...fOptions }, second ?? undefined);
      zone.close();
      return { thumb: btoa(gray), thumbH: h, detMs: f.detMs, recMs: f.recMs, reads: f.reads };
    }
    const found = await ocr!.detect(zone);
    const read = await ocr!.read(zone, found.found);
    zone.close();
    return { thumb: btoa(gray), thumbH: h, detMs: found.ms, recMs: read.ms, reads: read.reads };
  },
  async findObjects(jpeg: string) {
    const picture = await bitmap(jpeg);
    const found = await objects!.detect(picture);
    const { width, height } = picture;
    const context = new OffscreenCanvas(width, height).getContext("2d")!;
    context.drawImage(picture, 0, 0);
    picture.close();
    const rgba = context.getImageData(0, 0, width, height).data;
    const gray = new Uint8Array(width * height);
    for (let i = 0; i < gray.length; i++) gray[i] = (rgba[i * 4]! * 3 + rgba[i * 4 + 1]! * 6 + rgba[i * 4 + 2]!) / 10;
    const bikes = found.bikes.map((b) => ({ ...b, tyreLeft: tyreEdge(gray, width, height, b, -1), tyreRight: tyreEdge(gray, width, height, b, 1) }));
    return { ...found, bikes };
  },
});
document.body.dataset.ready = "true";

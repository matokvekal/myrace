/**
 * Strategy F building blocks: better plate localisation and preprocessing in front of an UNCHANGED recogniser.
 * The text detector is run on several views of the same frame (halves of the band at higher scale, the band
 * rotated by a few angles, optionally with more contrast); every view is read; the reads are mapped back to the
 * original frame and merged. Rotation doubles as perspective/tilt correction: a plate tilted by the same angle
 * becomes level in that view. An optional second recogniser re-reads only the uncertain boxes.
 * Experimental: browser only, measured by tests/strategyF.mjs.
 */
import type { Box, OcrRead, RecognitionEngine } from "./engine";
import { isBibText } from "./engine";

export interface LocalizerOptions {
  /** Horizontal tiles of the band (1 = whole band). Tiles overlap by 15%. */
  tiles: number;
  /** Extra views of the band rotated by these angles (degrees). */
  angles: number[];
  /** CSS contrast factor applied to every view (1 = none). */
  contrast: number;
  /** Re-read boxes whose number is below this confidence (or not a number) with `second`. 0 = off. */
  secondBelow: number;
}

export const NO_FUNCTIONS: LocalizerOptions = { tiles: 1, angles: [], contrast: 1, secondBelow: 0 };

export interface LocalizedRead extends OcrRead { via: string }

const view = async (src: ImageBitmap, sx: number, sy: number, sw: number, sh: number, contrast: number) => {
  const c = new OffscreenCanvas(Math.max(1, Math.round(sw)), Math.max(1, Math.round(sh)));
  const ctx = c.getContext("2d")!;
  if (contrast !== 1) ctx.filter = `contrast(${contrast})`;
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return createImageBitmap(c);
};

/** The band rotated by `deg` on a grey canvas big enough to hold it. */
const rotate = async (src: ImageBitmap, deg: number, contrast: number) => {
  const a = (deg * Math.PI) / 180, cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
  const w = Math.ceil(src.width * cos + src.height * sin), h = Math.ceil(src.width * sin + src.height * cos);
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, w, h);
  if (contrast !== 1) ctx.filter = `contrast(${contrast})`;
  ctx.translate(w / 2, h / 2);
  ctx.rotate(a);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return { bitmap: await createImageBitmap(c), w, h };
};

const iou = (a: Box, b: Box) => {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)), y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (x * y) / (a.w * a.h + b.w * b.h - x * y || 1);
};

/** Strongest first: a number beats other text, then confidence. Boxes overlapping a stronger one are dropped. */
export function mergeReads(reads: LocalizedRead[]): LocalizedRead[] {
  const rank = (r: OcrRead) => (isBibText(r.text) ? 1 : 0) * 2 + r.confidence;
  const kept: LocalizedRead[] = [];
  for (const r of [...reads].sort((a, b) => rank(b) - rank(a))) if (!kept.some((k) => iou(k.box, r.box) > 0.3)) kept.push(r);
  return kept;
}

export async function readPlates(engine: RecognitionEngine, zone: ImageBitmap, o: LocalizerOptions, second?: RecognitionEngine) {
  let detMs = 0, recMs = 0, passes = 0;
  const pending: { bitmap: ImageBitmap; read: LocalizedRead; local: Box }[] = [];
  const all: LocalizedRead[] = [];
  const views: { bitmap: ImageBitmap; toZone: (b: Box) => Box; tag: string }[] = [];

  const bases: { bitmap: ImageBitmap; toZone: (b: Box) => Box; tag: string }[] = [{ bitmap: zone, toZone: (b) => b, tag: "0" }];
  for (const deg of o.angles) {
    const r = await rotate(zone, deg, o.contrast);
    const a = (deg * Math.PI) / 180;
    // Box centre back through the inverse rotation; size approximated by the rotated rectangle's bounding box.
    const toZone = (b: Box): Box => {
      const cx = (b.x + b.w / 2) * r.w - r.w / 2, cy = (b.y + b.h / 2) * r.h - r.h / 2;
      const ox = (cx * Math.cos(a) + cy * Math.sin(a) + zone.width / 2) / zone.width, oy = (-cx * Math.sin(a) + cy * Math.cos(a) + zone.height / 2) / zone.height;
      const bw = (b.w * r.w * Math.abs(Math.cos(a)) + b.h * r.h * Math.abs(Math.sin(a))) / zone.width, bh = (b.w * r.w * Math.abs(Math.sin(a)) + b.h * r.h * Math.abs(Math.cos(a))) / zone.height;
      return { x: ox - bw / 2, y: oy - bh / 2, w: bw, h: bh };
    };
    bases.push({ bitmap: r.bitmap, toZone, tag: String(deg) });
  }
  for (const base of bases) {
    const W = base.bitmap.width, H = base.bitmap.height;
    const tileW = o.tiles > 1 ? W / (1 + (o.tiles - 1) * 0.85) : W;
    for (let t = 0; t < o.tiles; t++) {
      const sx = o.tiles > 1 ? t * tileW * 0.85 : 0;
      const needsCopy = o.tiles > 1 || (o.contrast !== 1 && base.tag === "0");
      const bitmap = needsCopy ? await view(base.bitmap, sx, 0, tileW, H, o.contrast) : base.bitmap;
      const d = await engine.detect(bitmap);
      const r = await engine.read(bitmap, d.found);
      detMs += d.ms; recMs += r.ms; passes++;
      for (const read of r.reads) {
        const inBase: Box = { x: (sx + read.box.x * tileW) / W, y: read.box.y, w: (read.box.w * tileW) / W, h: read.box.h };
        const lr: LocalizedRead = { ...read, box: base.toZone(inBase), via: `${base.tag}/${t}` };
        all.push(lr);
        pending.push({ bitmap, read: lr, local: read.box });
      }
      views.push({ bitmap, toZone: base.toZone, tag: base.tag });
    }
  }
  let rescued = 0;
  if (second && o.secondBelow > 0) {
    for (const p of pending) {
      if (isBibText(p.read.text) && p.read.confidence >= o.secondBelow) continue;
      const r = await second.read(p.bitmap, [p.local]);
      recMs += r.ms;
      const alt = r.reads[0];
      if (alt && isBibText(alt.text) && alt.confidence >= o.secondBelow && alt.confidence > (isBibText(p.read.text) ? p.read.confidence : 0)) {
        p.read.text = alt.text; p.read.confidence = alt.confidence; p.read.via += "+alt"; rescued++;
      }
    }
  }
  for (const v of views) if (v.bitmap !== zone) v.bitmap.close();
  for (const b of bases) if (b.bitmap !== zone) b.bitmap.close();
  return { reads: mergeReads(all), detMs, recMs, passes, rescued };
}

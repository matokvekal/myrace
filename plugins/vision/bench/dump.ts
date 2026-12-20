/**
 * Runs the real models once over every frame of the dataset and hands the raw results to the node side, which
 * stores them. Every strategy is then measured on exactly these results (see simulate.ts).
 */
import { zoneRect } from "../camera/zone";
import { createPaddleEngine } from "../recognition/paddleEngine";
import { MODEL_SETS, type ModelSetId } from "../recognition/models";
import { drawScene } from "./render";
import { BENCH_FPS, SCENARIOS } from "./scenarios";

export const THUMB = { w: 384, h: 81 };

async function dump(modelSet: ModelSetId, detMaxSide: number, name: string) {
  const engine = await createPaddleEngine({ assetsUrl: new URL(import.meta.env.BASE_URL, location.href).href, modelSet, backend: "wasm", detMaxSide, maxBoxes: 12 });
  const scenario = SCENARIOS.find((s) => s.name === name)!;
  const canvas = new OffscreenCanvas(1920, 1080), g = canvas.getContext("2d")!;
  const small = new OffscreenCanvas(THUMB.w, THUMB.h), sg = small.getContext("2d", { willReadFrequently: true })!;
  const r = zoneRect(1920, 1080);
  const frames = [];
  for (let i = 0; i < Math.round(scenario.duration * BENCH_FPS); i++) {
    drawScene(g, scenario, i / BENCH_FPS);
    const zone = await createImageBitmap(canvas, r.x, r.y, r.w, r.h);
    sg.drawImage(zone, 0, 0, THUMB.w, THUMB.h);
    const rgba = sg.getImageData(0, 0, THUMB.w, THUMB.h).data;
    let gray = "";
    for (let p = 0; p < rgba.length; p += 4) gray += String.fromCharCode((rgba[p]! * 3 + rgba[p + 1]! * 6 + rgba[p + 2]!) / 10);
    const found = await engine.detect(zone);
    const read = await engine.read(zone, found.found);
    zone.close();
    frames.push({ thumb: btoa(gray), detMs: found.ms, recMs: read.ms, reads: read.reads });
  }
  await engine.dispose();
  return { model: modelSet, label: MODEL_SETS[modelSet].label, detMaxSide, scenario: name, fps: BENCH_FPS, thumb: THUMB, frames };
}

(window as unknown as { visionDump: typeof dump }).visionDump = dump;
document.body.dataset.ready = "true";

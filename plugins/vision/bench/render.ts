/** Draws a scenario at time t. Lettering that is not a number stays on screen to catch false positives. */
import type { Scenario } from "./scenarios";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const plates = new Map<string, OffscreenCanvas>();

function flatPlate(bib: string, digit: number): OffscreenCanvas {
  const key = `${bib}@${digit}`;
  const cached = plates.get(key);
  if (cached) return cached;
  const h = digit * 2, w = Math.round(digit * 3.3);
  const flat = new OffscreenCanvas(w, h);
  const f = flat.getContext("2d")!;
  f.fillStyle = "#fff";
  f.fillRect(0, 0, w, h);
  f.fillStyle = "#c1121f";
  f.fillRect(0, 0, w, h * 0.16);
  f.fillStyle = "#000";
  f.textAlign = "center";
  f.textBaseline = "middle";
  f.font = `bold ${Math.round(digit * 1.38)}px Arial`;
  f.fillText(bib, w / 2, h * 0.6, w * 0.92);
  plates.set(key, flat);
  return flat;
}

export function drawScene(g: Ctx, scenario: Scenario, t: number): void {
  g.filter = "none";
  g.fillStyle = "#5b6b52";
  g.fillRect(0, 0, 1920, 1080);
  g.fillStyle = "#4a4a4e";
  g.fillRect(0, 300, 1920, 500);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#fff";
  g.font = "bold 40px Arial";
  ["SHIMANO", "BOSS SOLO", "IZO"].forEach((text, i) => g.fillText(text, 480 + i * 480, 405));
  for (const p of scenario.plates) {
    const q = (t - p.enter) / (p.leave - p.enter);
    if (q < 0 || q > 1) continue;
    const mix = (a: number, b: number) => a + (b - a) * q;
    const flat = flatPlate(p.bib, Math.round(mix(p.size[0], p.size[1])));
    const { width: w, height: h } = flat;
    const cx = mix(p.from[0], p.to[0]), cy = mix(p.from[1], p.to[1]);
    const yaw = (p.yaw * Math.PI) / 180, focal = w * 2.2;
    const project = (x: number) => {
      const u = x - w / 2, s = focal / (focal + u * Math.sin(yaw));
      return { x: cx + u * Math.cos(yaw) * s, s };
    };
    g.filter = p.blur ? `blur(${p.blur}px)` : "none";
    for (let x = 0; x < w; x++) {
      const a = project(x), b = project(x + 1);
      g.drawImage(flat, x, 0, 1, h, a.x, cy - (h * a.s) / 2, b.x - a.x + 1, h * a.s);
    }
    g.filter = "none";
  }
}

/**
 * Debug overlay: draws what the detector, tracker and recogniser actually produced (LiveScene), the adjustable
 * crossing line, and the live registration list. Nothing here is simulated.
 *   blue   rider (detected bicycle + rider)      yellow  detected number plate      green  number validated
 */
import type { Line } from "../crossing/crossing";
import type { LiveScene, Row } from "../crossing/live";

export const COLOURS = { rider: "#3b82f6", plate: "#facc15", ok: "#22c55e" };
interface LineState { a: { x: number; y: number }; b: { x: number; y: number }; flip: boolean; /** The direction was chosen by hand (lab page): the camera's front/rear role no longer sets it. */ flipSet?: boolean }
/**
 * The finish line is horizontal by default, across 80% of the picture, in the middle. Portrait and landscape need no separate
 * line: it is stored as shares of the picture, and a rotation only changes the picture's shape.
 */
export const DEFAULT_LINE: LineState = { a: { x: 0.1, y: 0.5 }, b: { x: 0.9, y: 0.5 }, flip: false };
/** Versioned: the old default was a vertical line, and a phone that had only ever used the default must get the new one. */
const keyOf = (cameraId: string) => `vision.line.v2.${cameraId}`;
export const LINE_Y_RANGE = { min: 0.05, max: 0.95 };

/**
 * Which side riders come from, by camera role. A FRONT camera faces the approaching riders: they move down the picture, so
 * "behind" the line is above it. A REAR camera sees them leave: they move up, so behind is below.
 */
export const flipFor = (role: "front" | "rear"): boolean => role === "front";

/** Riders come from the side where `behind` lies. Default: left to right across a vertical line. */
export function toLine(s: LineState): Line {
  const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, len = Math.hypot(dx, dy) || 1;
  const nx = dy / len, ny = -dx / len; // points to the right of a->b
  const k = s.flip ? 0.2 : -0.2;
  return { a: s.a, b: s.b, behind: { x: (s.a.x + s.b.x) / 2 + nx * k, y: (s.a.y + s.b.y) / 2 + ny * k } };
}

export function createOverlay(el: { world: HTMLElement; canvas: HTMLCanvasElement; handleA: HTMLElement; handleB: HTMLElement; hud: HTMLElement }, onLine: (line: Line) => void) {
  let line: LineState = { ...DEFAULT_LINE, a: { ...DEFAULT_LINE.a }, b: { ...DEFAULT_LINE.b } };
  let cameraId = "";
  let role: "front" | "rear" = "front";
  let handles = true;
  const g = el.canvas.getContext("2d")!;
  let debug = true;
  const place = () => {
    for (const [h, p] of [[el.handleA, line.a], [el.handleB, line.b]] as const) { h.style.left = `${p.x * 100}%`; h.style.top = `${p.y * 100}%`; }
  };
  const commit = () => { if (cameraId) localStorage.setItem(keyOf(cameraId), JSON.stringify(line)); place(); onLine(toLine(line)); };
  for (const [h, which] of [[el.handleA, "a"], [el.handleB, "b"]] as const) {
    h.onpointerdown = (e) => { h.setPointerCapture(e.pointerId); e.preventDefault(); };
    h.onpointermove = (e) => {
      if (!h.hasPointerCapture(e.pointerId)) return;
      const r = el.world.getBoundingClientRect();
      line[which] = { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
      commit();
    };
  }
  place();

  function size(): [number, number] {
    const w = el.world.clientWidth, h = el.world.clientHeight, d = window.devicePixelRatio || 1;
    if (el.canvas.width !== Math.round(w * d) || el.canvas.height !== Math.round(h * d)) { el.canvas.width = Math.round(w * d); el.canvas.height = Math.round(h * d); }
    g.setTransform(d, 0, 0, d, 0, 0);
    return [w, h];
  }
  const rect = (b: { x: number; y: number; w: number; h: number }, W: number, H: number, colour: string, width: number) => {
    g.strokeStyle = colour; g.lineWidth = width; g.strokeRect(b.x * W, b.y * H, b.w * W, b.h * H);
  };
  const label = (text: string, x: number, y: number, bg: string, fg: string, px: number) => {
    g.font = `800 ${px}px system-ui, sans-serif`;
    const w = g.measureText(text).width + 10;
    g.fillStyle = bg; g.fillRect(x, y - px - 6, w, px + 6);
    g.fillStyle = fg; g.textBaseline = "alphabetic"; g.fillText(text, x + 5, y - 5);
  };

  return {
    get line(): Line { return toLine(line); },
    /** Loads this camera's saved line (per camera, kept on the device) and takes the direction from its role. */
    useCamera(id: string, r: "front" | "rear") {
      cameraId = id; role = r;
      let saved: Partial<LineState> = {};
      try { saved = JSON.parse(localStorage.getItem(keyOf(id)) ?? "{}") as Partial<LineState>; } catch { /* default */ }
      const ok = (p: unknown): p is { x: number; y: number } => !!p && Number.isFinite((p as { x: number }).x) && Number.isFinite((p as { y: number }).y);
      line = { a: ok(saved.a) ? saved.a : { ...DEFAULT_LINE.a }, b: ok(saved.b) ? saved.b : { ...DEFAULT_LINE.b }, flip: !!saved.flip, flipSet: !!saved.flipSet };
      if (!line.flipSet) line.flip = flipFor(role);
      place(); onLine(toLine(line));
    },
    /** The camera moved to another position: front and rear see riders going opposite ways. */
    setRole(r: "front" | "rear") { role = r; if (!line.flipSet) { line.flip = flipFor(r); commit(); } },
    /** Moves the whole line up or down (touch drag on the picture); the slope and the 80% width stay. */
    moveY(y: number) {
      const mid = (line.a.y + line.b.y) / 2;
      const target = Math.min(LINE_Y_RANGE.max, Math.max(LINE_Y_RANGE.min, y));
      const dy = target - mid;
      line = { ...line, a: { x: line.a.x, y: Math.min(1, Math.max(0, line.a.y + dy)) }, b: { x: line.b.x, y: Math.min(1, Math.max(0, line.b.y + dy)) } };
      commit();
    },
    get y(): number { return (line.a.y + line.b.y) / 2; },
    /** The x range the line covers, to tell a touch on the line from a touch beside it. */
    get span(): [number, number] { return [Math.min(line.a.x, line.b.x), Math.max(line.a.x, line.b.x)]; },
    setHandles(on: boolean) { handles = on; el.handleA.hidden = el.handleB.hidden = !on; },
    flip() { line.flip = !line.flip; line.flipSet = true; commit(); },
    preset(kind: "vertical" | "horizontal" | "reset") {
      line = kind === "vertical" ? { a: { x: 0.5, y: 0.08 }, b: { x: 0.5, y: 0.92 }, flip: line.flip, flipSet: line.flipSet } : { ...DEFAULT_LINE, a: { ...DEFAULT_LINE.a }, b: { ...DEFAULT_LINE.b }, flip: line.flipSet ? line.flip : flipFor(role), flipSet: line.flipSet };
      commit();
    },
    setDebug(on: boolean) { debug = on; el.hud.hidden = !on; el.handleA.hidden = el.handleB.hidden = !on || !handles; },
    announce() { onLine(toLine(line)); },
    draw(scene: LiveScene | null, hud: string) {
      const [W, H] = size();
      g.clearRect(0, 0, W, H);
      // The line: black and white, always visible, whatever the overlay switch says.
      const pa = [line.a.x * W, line.a.y * H], pb = [line.b.x * W, line.b.y * H];
      const path = () => { g.beginPath(); g.moveTo(pa[0]!, pa[1]!); g.lineTo(pb[0]!, pb[1]!); };
      g.lineCap = "butt";
      path(); g.setLineDash([]); g.strokeStyle = "#000"; g.lineWidth = 10; g.stroke();
      path(); g.strokeStyle = "#fff"; g.lineWidth = 6; g.stroke();
      path(); g.strokeStyle = "#000"; g.lineWidth = 6; g.setLineDash([12, 12]); g.stroke();
      g.setLineDash([]);
      // Direction of travel: a white arrow beside the middle of the line, pointing to the side riders go to.
      const mx = (pa[0]! + pb[0]!) / 2, my = (pa[1]! + pb[1]!) / 2;
      const pdx = pb[0]! - pa[0]!, pdy = pb[1]! - pa[1]!, plen = Math.hypot(pdx, pdy) || 1;
      const sign = line.flip ? -1 : 1;
      const ux = (pdy / plen) * sign, uy = (-pdx / plen) * sign; // unit vector to the far side, in pixels
      const tx = mx + ux * 24, ty = my + uy * 24;
      g.fillStyle = "#fff"; g.strokeStyle = "#000"; g.lineWidth = 3;
      g.beginPath(); g.moveTo(tx + ux * 14, ty + uy * 14); g.lineTo(tx - uy * 10, ty + ux * 10); g.lineTo(tx + uy * 10, ty - ux * 10); g.closePath(); g.stroke(); g.fill();
      if (!debug || !scene) { el.hud.textContent = hud; return; }
      const { riders, plates } = scene.drawn();
      const px = Math.max(13, Math.round(H * 0.035));
      const bibOf = new Map(riders.map((r) => [r.id, r.bib]));
      for (const p of plates) {
        const ok = p.trackId !== null && bibOf.get(p.trackId) === p.text;
        rect(p.box, W, H, ok ? COLOURS.ok : COLOURS.plate, 3);
        if (!ok) { g.font = `600 ${Math.max(11, px - 4)}px system-ui`; g.fillStyle = COLOURS.plate; g.fillText(`${p.text} ${p.confidence.toFixed(2)}`, p.box.x * W, p.box.y * H + p.box.h * H + Math.max(11, px - 4)); }
      }
      for (const r of riders) {
        const ok = !!r.bib;
        rect(r.box, W, H, ok ? COLOURS.ok : COLOURS.rider, r.crossed ? 5 : 3);
        const x = r.box.x * W, y = r.box.y * H;
        if (r.bib) label(`${r.bib}${r.crossed ? " ✓" : ""}`, x, y, COLOURS.ok, "#000", px + 4);
        else if (r.tentative) label(`?${r.tentative}${r.crossed ? " ✓" : ""}`, x, y, "#fbbf24", "#000", px);
        else label(`#${r.id}${r.crossed ? " ✓" : ""}`, x, y, COLOURS.rider, "#fff", Math.max(11, px - 5));
      }
      el.hud.textContent = hud;
    },
  };
}

const fmt = (ms: number | null, clock: (ms: number) => string) => (ms === null ? "-" : clock(ms));
const CHIP: Record<Row["state"], [string, string]> = {
  registered: ["REGISTERED", "ok"],
  crossed: ["CROSSED · no BIB", "warn"],
  recognised: ["BIB read · not crossed", "wait"],
};

/** The live list: crossing order (by time), then riders recognised but not across the line yet. */
export function renderRows(list: HTMLElement, rows: Row[], clock: (ms: number) => string): void {
  const sig = JSON.stringify(rows);
  if (list.dataset.sig === sig) return;
  list.dataset.sig = sig;
  const head = document.createElement("div");
  head.className = "reg head";
  head.innerHTML = "<span>#</span><span>BIB</span><span>crossed at</span><span>status</span>";
  list.replaceChildren(head, ...[...rows].reverse().map((r) => {
    const d = document.createElement("div");
    d.className = `reg ${CHIP[r.state][1]}`;
    const [text] = CHIP[r.state];
    d.innerHTML = `<span>${r.position ?? "·"}</span><b>${r.bib ?? "?"}</b><span>${fmt(r.crossedMs, clock)}${r.uncertaintyMs !== null ? ` ±${Math.round(r.uncertaintyMs)} ms` : ""}${r.tied ? " (tied)" : ""}</span><span><i class="dot ${r.bib ? "on" : ""}" title="number validated"></i><i class="dot ${r.crossedMs !== null ? "on" : ""}" title="crossed the line"></i> ${text}${r.note ? `<small>${r.note}</small>` : ""}</span>`;
    return d;
  }));
}

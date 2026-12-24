/**
 * Camera calibration directly on the live picture: tap a quadrant to say where this camera stands, drag the yellow detection zone
 * (move by its body, resize by its corners) and drag the black-and-white finish line up or down. No separate screen, no dropdowns.
 * Every change goes to the detection engine at once (zoneConfig / overlay) and is kept per camera.
 *
 * The hit tests and the drag arithmetic are pure functions (below) so they can be tested without a browser.
 */
import { clampZone, MIN_ZONE, type Rect } from "../camera/zone";

export const QUADRANTS = [
  { id: "front-left", label: "FRONT LEFT", role: "front" },
  { id: "front-right", label: "FRONT RIGHT", role: "front" },
  { id: "rear-left", label: "REAR LEFT", role: "rear" },
  { id: "rear-right", label: "REAR RIGHT", role: "rear" },
] as const;
export type QuadrantId = (typeof QUADRANTS)[number]["id"];
export type Corner = "nw" | "ne" | "sw" | "se";
export interface Pt { x: number; y: number }
export type Hit = { kind: "corner"; corner: Corner } | { kind: "line" } | { kind: "zone" } | { kind: "quadrant"; id: QuadrantId };

/** Touch targets in CSS pixels: a corner knob and the band around the line. */
export const CORNER_PX = 30;
export const LINE_PX = 24;

/** The quadrant of the picture a point (0..1) lies in. Top row looks at the front of the field, bottom row at the rear. */
export const quadrantAt = (p: Pt): QuadrantId => `${p.y < 0.5 ? "front" : "rear"}-${p.x < 0.5 ? "left" : "right"}` as QuadrantId;

/**
 * What a touch at `p` (0..1 of the picture) is on. Order matters: a corner knob wins over the line, the line over the zone's body
 * (the line normally runs through the zone), and anything else is a quadrant tap.
 * `lineY` and `span` are already in picture-on-screen coordinates (digital zoom applied by the caller).
 */
export function hitTest(p: Pt, view: { w: number; h: number }, zone: Rect, line: { y: number; span: [number, number] }): Hit {
  const px = (v: number, size: number) => v * size;
  const corners: [Corner, Pt][] = [["nw", { x: zone.x, y: zone.y }], ["ne", { x: zone.x + zone.w, y: zone.y }], ["sw", { x: zone.x, y: zone.y + zone.h }], ["se", { x: zone.x + zone.w, y: zone.y + zone.h }]];
  let best: { corner: Corner; d: number } | null = null;
  for (const [corner, c] of corners) {
    const d = Math.hypot(px(p.x - c.x, view.w), px(p.y - c.y, view.h));
    if (d <= CORNER_PX && (!best || d < best.d)) best = { corner, d };
  }
  if (best) return { kind: "corner", corner: best.corner };
  const onLine = Math.abs(px(p.y - line.y, view.h)) <= LINE_PX && p.x >= line.span[0] - LINE_PX / view.w && p.x <= line.span[1] + LINE_PX / view.w;
  if (onLine) return { kind: "line" };
  if (p.x >= zone.x && p.x <= zone.x + zone.w && p.y >= zone.y && p.y <= zone.y + zone.h) return { kind: "zone" };
  return { kind: "quadrant", id: quadrantAt(p) };
}

/** The zone moved by (dx, dy) (shares of the picture), kept inside the picture. */
export const moveZone = (z: Rect, dx: number, dy: number): Rect => clampZone({ ...z, x: Math.min(1 - z.w, Math.max(0, z.x + dx)), y: Math.min(1 - z.h, Math.max(0, z.y + dy)) });

/** The zone with one corner dragged by (dx, dy); the opposite corner stays, and the size never drops under the minimum. */
export function resizeZone(z: Rect, corner: Corner, dx: number, dy: number): Rect {
  let left = z.x, top = z.y, right = z.x + z.w, bottom = z.y + z.h;
  if (corner === "nw" || corner === "sw") left = Math.min(right - MIN_ZONE.w, Math.max(0, left + dx));
  else right = Math.max(left + MIN_ZONE.w, Math.min(1, right + dx));
  if (corner === "nw" || corner === "ne") top = Math.min(bottom - MIN_ZONE.h, Math.max(0, top + dy));
  else bottom = Math.max(top + MIN_ZONE.h, Math.min(1, bottom + dy));
  return clampZone({ x: left, y: top, w: right - left, h: bottom - top });
}

/** Digital zoom scales the line's layer about the centre; the zone is already in screen shares. */
export const lineToScreen = (y: number, zoom: number): number => 0.5 + (y - 0.5) * Math.max(1, zoom);
export const lineFromScreen = (y: number, zoom: number): number => 0.5 + (y - 0.5) / Math.max(1, zoom);

// ---- DOM ----------------------------------------------------------------------------------------------------------------------

export interface CalibrationHost {
  /** The picture's box (the stage); the layer covers it exactly. */
  stage: HTMLElement;
  zone: { get(): Rect; set(z: Rect): void; onChange(l: (z: Rect) => void): () => void };
  line: { readonly y: number; readonly span: [number, number]; moveY(y: number): void };
  digitalZoom(): number;
  position(): string;
  choose(id: QuadrantId | null): void;
}

export const CALIBRATION_CSS = `
#eCal { position: absolute; inset: 0; z-index: 6; touch-action: none; user-select: none; -webkit-user-select: none; }
#eCal[data-locked="true"] { pointer-events: none; }
#eCal .qd { position: absolute; width: 50%; height: 50%; display: flex; padding: 8px; box-sizing: border-box; font: 800 13px system-ui, sans-serif; letter-spacing: .05em; color: #fff; text-shadow: 0 1px 3px #000; border: 3px solid transparent; pointer-events: none; }
#eCal[data-locked="true"] .qd, #eCal[data-locked="true"] .cross { display: none; }
#eCal .qd[data-i="0"] { left: 0; top: 0; align-items: flex-start; justify-content: flex-start; } #eCal .qd[data-i="1"] { right: 0; top: 0; align-items: flex-start; justify-content: flex-end; }
#eCal .qd[data-i="2"] { left: 0; bottom: 0; align-items: flex-end; justify-content: flex-start; } #eCal .qd[data-i="3"] { right: 0; bottom: 0; align-items: flex-end; justify-content: flex-end; }
#eCal .qd[aria-pressed="true"] { background: rgba(34, 197, 94, .28); border-color: #22c55e; }
#eCal .cross::before, #eCal .cross::after { content: ""; position: absolute; background: rgba(255, 255, 255, .55); pointer-events: none; }
#eCal .cross::before { left: 50%; top: 0; bottom: 0; width: 1px; } #eCal .cross::after { top: 50%; left: 0; right: 0; height: 1px; }
#eCal .cross { position: absolute; inset: 0; pointer-events: none; }
#eCal .zone { position: absolute; border: 3px solid #facc15; box-shadow: 0 0 0 1px rgba(0,0,0,.6); box-sizing: border-box; pointer-events: none; }
#eCal[data-locked="true"] .zone { border-width: 2px; }
#eCal .knob { position: absolute; width: 18px; height: 18px; background: #facc15; border: 2px solid #000; border-radius: 3px; transform: translate(-50%, -50%); pointer-events: none; }
#eCal[data-locked="true"] .knob { display: none; }
`;

/** Builds the layer inside the stage and wires the touch handling. Returns what the page needs to drive it. */
export function mountCalibration(host: CalibrationHost): { el: HTMLElement; setLocked(locked: boolean): void; paint(): void } {
  const el = Object.assign(document.createElement("div"), { id: "eCal" });
  el.dataset.locked = "false";
  const quads = QUADRANTS.map((q, i) => {
    const d = document.createElement("div");
    d.className = "qd"; d.textContent = q.label; d.dataset.i = String(i); d.setAttribute("aria-hidden", "true");
    return d;
  });
  const cross = Object.assign(document.createElement("div"), { className: "cross" });
  const zone = Object.assign(document.createElement("div"), { className: "zone" });
  zone.setAttribute("data-testid", "detection-zone");
  const knobs = (["nw", "ne", "sw", "se"] as const).map(() => Object.assign(document.createElement("div"), { className: "knob" }));
  el.append(cross, ...quads, zone, ...knobs);
  host.stage.append(el);

  const paint = () => {
    const z = host.zone.get();
    Object.assign(zone.style, { left: `${z.x * 100}%`, top: `${z.y * 100}%`, width: `${z.w * 100}%`, height: `${z.h * 100}%` });
    const at: Pt[] = [{ x: z.x, y: z.y }, { x: z.x + z.w, y: z.y }, { x: z.x, y: z.y + z.h }, { x: z.x + z.w, y: z.y + z.h }];
    knobs.forEach((k, i) => { k.style.left = `${at[i]!.x * 100}%`; k.style.top = `${at[i]!.y * 100}%`; });
    quads.forEach((d, i) => { const on = QUADRANTS[i]!.id === host.position(); d.setAttribute("aria-pressed", String(on)); d.textContent = (on ? "✓ " : "") + QUADRANTS[i]!.label; });
  };
  host.zone.onChange(paint);

  let drag: { hit: Hit; start: Pt; zone: Rect; lineY: number; moved: boolean } | null = null;
  const point = (e: PointerEvent): { p: Pt; view: { w: number; h: number } } => {
    const r = el.getBoundingClientRect();
    return { p: { x: (e.clientX - r.left) / (r.width || 1), y: (e.clientY - r.top) / (r.height || 1) }, view: { w: r.width, h: r.height } };
  };
  el.addEventListener("pointerdown", (e) => {
    if (el.dataset.locked === "true") return;
    const { p, view } = point(e);
    const z = host.digitalZoom();
    const hit = hitTest(p, view, host.zone.get(), { y: lineToScreen(host.line.y, z), span: host.line.span });
    drag = { hit, start: p, zone: host.zone.get(), lineY: host.line.y, moved: false };
    el.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  el.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const { p, view } = point(e);
    const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
    if (Math.hypot(dx * view.w, dy * view.h) > 8) drag.moved = true;
    if (!drag.moved) return;
    if (drag.hit.kind === "line") host.line.moveY(lineFromScreen(lineToScreen(drag.lineY, host.digitalZoom()) + dy, host.digitalZoom()));
    else if (drag.hit.kind === "zone") host.zone.set(moveZone(drag.zone, dx, dy));
    else if (drag.hit.kind === "corner") host.zone.set(resizeZone(drag.zone, drag.hit.corner, dx, dy));
  });
  const end = (e: PointerEvent) => {
    const d = drag;
    drag = null;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    // A tap (no drag) on the picture outside the zone and the line picks the quadrant; tapping the chosen one again clears it.
    if (d && !d.moved && d.hit.kind === "quadrant") host.choose(d.hit.id === host.position() ? null : d.hit.id);
    paint();
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", () => { drag = null; });
  paint();
  return { el, setLocked(locked) { el.dataset.locked = String(locked); if (locked) drag = null; }, paint };
}

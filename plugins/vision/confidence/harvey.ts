/**
 * Harvey-ball icons for the judging interface: a small circle filled to a quarter, half, three quarters or fully. Meaning is
 * carried by the SHAPE (fill amount) and a text label, never by colour alone; it uses `currentColor`, so it works in light
 * and dark mode. Unknown is an empty circle.
 */
import type { Display } from "./engine";

export const FILL: Record<Display, number> = { UNKNOWN: 0, LOW: 0.25, MEDIUM: 0.5, HIGH: 0.75, VERY_HIGH: 1 };
export const LABEL: Record<Display, string> = { UNKNOWN: "unknown", LOW: "low confidence", MEDIUM: "medium confidence", HIGH: "high confidence", VERY_HIGH: "very high confidence" };

/** SVG markup, 16 px by default. `what` names the thing it describes: "BIB" or "Position". */
export function harveySvg(level: Display, what: string, size = 16): string {
  const r = 7, c = 8, f = FILL[level];
  const label = `${what}: ${LABEL[level]}`;
  let fill = "";
  if (f >= 1) fill = `<circle cx="${c}" cy="${c}" r="${r}" fill="currentColor"/>`;
  else if (f > 0) {
    const a = f * 2 * Math.PI - Math.PI / 2;
    const x = (c + r * Math.cos(a)).toFixed(3), y = (c + r * Math.sin(a)).toFixed(3);
    fill = `<path d="M${c} ${c} L${c} ${c - r} A${r} ${r} 0 ${f > 0.5 ? 1 : 0} 1 ${x} ${y} Z" fill="currentColor"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 16 16" role="img" aria-label="${label}"><title>${label}</title><circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="currentColor" stroke-width="1.5"/>${fill}</svg>`;
}

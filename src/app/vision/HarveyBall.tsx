import type { ReactElement } from "react";

export type Display = "UNKNOWN" | "LOW" | "MEDIUM" | "HIGH" | "VERY_HIGH";
const FILL: Record<Display, number> = { UNKNOWN: 0, LOW: 0.25, MEDIUM: 0.5, HIGH: 0.75, VERY_HIGH: 1 };
export const LABEL: Record<Display, string> = { UNKNOWN: "unknown", LOW: "low confidence", MEDIUM: "medium confidence", HIGH: "high confidence", VERY_HIGH: "very high confidence" };

/**
 * Compact Harvey ball: the fill amount carries the meaning (empty / quarter / half / three-quarter / full), the accessible
 * name and tooltip say it in words, and everything is drawn in `currentColor`, so it works in light and dark and never
 * depends on colour alone.
 */
export function HarveyBall({ level, what, size = 14 }: { level: Display; what: string; size?: number }): ReactElement {
  const r = 7, c = 8, f = FILL[level];
  const label = `${what}: ${LABEL[level]}`;
  const a = f * 2 * Math.PI - Math.PI / 2;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" role="img" aria-label={label} data-level={level} style={{ flex: "none", verticalAlign: "-2px" }}>
      <title>{label}</title>
      <circle cx={c} cy={c} r={r} fill="none" stroke="currentColor" strokeWidth={1.5} />
      {f >= 1 && <circle cx={c} cy={c} r={r} fill="currentColor" />}
      {f > 0 && f < 1 && <path d={`M${c} ${c} L${c} ${c - r} A${r} ${r} 0 ${f > 0.5 ? 1 : 0} 1 ${(c + r * Math.cos(a)).toFixed(3)} ${(c + r * Math.sin(a)).toFixed(3)} Z`} fill="currentColor" />}
    </svg>
  );
}

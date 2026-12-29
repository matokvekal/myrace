/** Original artwork for a race without its own picture: drawn in code, so it needs no download and works offline. */
import { useId } from "react";

export type ArtKind = "MTB" | "Road" | "Gravel";

const SCENES: Record<ArtKind, { sky: [string, string]; far: string; mid: string; near: string; path: string; trees?: boolean; dashes?: boolean }> = {
  MTB: { sky: ["#8fd0f5", "#eaf7ff"], far: "#4f86a8", mid: "#2c7a55", near: "#17573a", path: "#e7a75a", trees: true },
  Road: { sky: ["#ffc98a", "#fff1d9"], far: "#8d7fb0", mid: "#5f9a63", near: "#3d7d46", path: "#4b5568", dashes: true },
  Gravel: { sky: ["#a9dcf0", "#fdf6e3"], far: "#7f9bb5", mid: "#d9b24c", near: "#b98a2e", path: "#efe3c6" },
};
const TREES = [[60, 372, 120], [118, 390, 92], [690, 352, 116], [740, 374, 140], [640, 392, 80], [190, 350, 60]];

export function artKind(race: { raceType?: string; type?: string | null }): ArtKind {
  if (/road|כביש/i.test(race.type ?? "")) return "Road";
  return race.raceType === "Gravel" ? "Gravel" : "MTB";
}

export default function RaceArt({ kind, className }: { kind: ArtKind; className?: string }) {
  const s = SCENES[kind];
  const sky = `sky${useId().replace(/:/g, "")}`;
  return (
    <svg className={className} viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" aria-hidden="true" data-art={kind}>
      <defs>
        <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={s.sky[0]} />
          <stop offset="1" stopColor={s.sky[1]} />
        </linearGradient>
      </defs>
      <rect width="800" height="450" fill={`url(#${sky})`} />
      <circle cx="640" cy="96" r="44" fill="#fff" opacity=".85" />
      <path d="M0 260L120 150l90 78 130-128 120 132 96-70 120 108 124-92v272H0z" fill={s.far} />
      <path d="M300 232l40-40 42 46-24-6-18 14-16-18z" fill="#fff" opacity=".8" />
      <path d="M0 292c140-60 250 10 380-12s240-70 420-6v176H0z" fill={s.mid} />
      <path d="M0 360c160-52 300 26 470 2s250-28 330-8v96H0z" fill={s.near} />
      <path d="M250 450C330 390 520 372 470 332s-70-46-20-70c-70 14-92 42-44 72s-190 54-356 116z" fill={s.path} />
      {s.dashes && <path d="M150 446C270 392 478 372 440 336s-52-48 8-72" fill="none" stroke="#fff" strokeWidth="3" strokeDasharray="16 14" />}
      {s.trees &&
        TREES.map(([x, y, h]) => (
          <path key={x} fill={s.near} d={`M${x} ${y - h}l${h * 0.28} ${h * 0.62}h${-h * 0.14}l${h * 0.26} ${h * 0.38}h${-h * 0.8}l${h * 0.26} ${-h * 0.38}h${-h * 0.14}z`} />
        ))}
    </svg>
  );
}

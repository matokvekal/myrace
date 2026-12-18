/**
 * Attaches recognized numbers to the tracks that crossed. A read belongs to the track whose box held the plate
 * in the SAME captured frame; the number never moves a crossing time or a position.
 */
import { isBibText, type OcrRead } from "../recognition/engine";
import type { Placed } from "./crossing";
import type { Track } from "./tracks";

export interface TimedRead { tMs: number; read: OcrRead }

export interface Named extends Placed {
  bib: string | null;
  /** Why there is no number, or why it should be checked. */
  note?: "never read" | "too few reads" | "no majority";
  reads: number;
  /** Every number seen on this track, most frequent first: "123x9 456x5". */
  seen: string;
}

export function associate(order: Placed[], tracks: Track[], reads: TimedRead[], options = { minReads: 2, minConfidence: 0.8, majority: 0.6, startList: null as ReadonlySet<string> | null }): Named[] {
  const votes = new Map<number, Map<string, number>>();
  for (const { tMs, read } of reads) {
    if (!isBibText(read.text) || read.confidence < options.minConfidence) continue;
    if (options.startList && !options.startList.has(read.text)) continue;
    const cx = read.box.x + read.box.w / 2, cy = read.box.y + read.box.h / 2;
    // Of the bikes holding the plate, the nearest one to the camera (its wheels lowest) hides the others.
    let owner: Track | null = null, lowest = -Infinity;
    for (const t of tracks) {
      const at = t.seen.find((o) => Math.abs(o.tMs - tMs) < 20);
      if (!at) continue;
      const b = at.box;
      // A handlebar plate sits in the front half of the bike, sometimes just above its box.
      if (cx < b.x || cx > b.x + b.w || cy < b.y - b.h * 0.25 || cy > b.y + b.h * 0.7) continue;
      if (b.y + b.h > lowest) { lowest = b.y + b.h; owner = t; }
    }
    if (!owner) continue;
    const mine = votes.get(owner.id) ?? new Map<string, number>();
    mine.set(read.text, (mine.get(read.text) ?? 0) + 1);
    votes.set(owner.id, mine);
  }
  return order.map((c) => {
    const mine = [...(votes.get(c.trackId) ?? [])].sort((a, b) => b[1] - a[1]);
    const total = mine.reduce((s, [, n]) => s + n, 0);
    const top = mine[0];
    const seen = mine.map(([bib, n]) => `${bib}x${n}`).join(" ");
    if (!top) return { ...c, bib: null, note: "never read" as const, reads: 0, seen };
    if (top[1] < options.minReads) return { ...c, bib: null, note: "too few reads" as const, reads: total, seen };
    if (top[1] / total < options.majority) return { ...c, bib: null, note: "no majority" as const, reads: total, seen };
    return { ...c, bib: top[0], reads: top[1], seen };
  });
}

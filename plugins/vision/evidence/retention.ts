/** Which evidence records to delete. Pure, so the limits can be tested without a browser. Oldest go first. */
export interface Limits { maxItems: number; maxBytes: number; retentionDays: number }
export interface Meta { id: string; createdAt: number; sizeBytes: number }
export const DEFAULT_LIMITS: Limits = { maxItems: 500, maxBytes: 200 * 1024 * 1024, retentionDays: 7 };

export function toDelete(records: Meta[], limits: Limits, now: number): string[] {
  const oldest = [...records].sort((a, b) => a.createdAt - b.createdAt);
  const gone = new Set<string>();
  // retention: anything older than the period (0 = keep until the other limits say otherwise)
  if (limits.retentionDays > 0) for (const r of oldest) if (now - r.createdAt > limits.retentionDays * 86_400_000) gone.add(r.id);
  let items = oldest.length - gone.size;
  let bytes = oldest.reduce((s, r) => s + (gone.has(r.id) ? 0 : r.sizeBytes), 0);
  for (const r of oldest) {
    if (items <= limits.maxItems && bytes <= limits.maxBytes) break;
    if (gone.has(r.id)) continue;
    gone.add(r.id); items--; bytes -= r.sizeBytes;
  }
  return [...gone];
}

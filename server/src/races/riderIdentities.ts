/**
 * Who a rider was at a given point of the audit log. A deleted rider's row is gone, so the
 * organizer's report rebuilds names from the publish snapshot plus the start-list events.
 * Pure: no database.
 */
export interface RiderIdentity {
  bibNumber?: number | null;
  firstName?: string | null;
  lastName?: string | null;
  category?: string | null;
  subCategory?: string | null;
  heat?: number | null;
}

export interface IdentityEvent {
  seq: number;
  type: string;
  payload: Record<string, unknown>;
}

const FIELDS = ["bibNumber", "firstName", "lastName", "category", "subCategory", "heat"] as const;

const pick = (from: Record<string, unknown> | undefined): RiderIdentity =>
  Object.fromEntries(FIELDS.filter((f) => from && f in from).map((f) => [f, from![f]])) as RiderIdentity;

/**
 * `events` oldest first (applied ones only). Returns, for each event that changes or removes a
 * rider, that rider as they were just BEFORE it, keyed by event sequence.
 */
export function identitiesBefore(
  seed: Record<string, Record<string, unknown>>,
  events: readonly IdentityEvent[],
): Map<number, RiderIdentity> {
  const riders = new Map<string, RiderIdentity>(Object.entries(seed).map(([uuid, r]) => [uuid, pick(r)]));
  const before = new Map<number, RiderIdentity>();
  for (const e of events) {
    if (e.type === "RiderAdded" || e.type === "RidersImported") {
      const p = e.payload as { rider?: Record<string, unknown>; riders?: Record<string, unknown>[] };
      for (const r of p.rider ? [p.rider] : p.riders ?? []) if (typeof r.uuid === "string") riders.set(r.uuid, pick(r));
      continue;
    }
    const p = e.payload as { riderUuid?: string; changes?: Record<string, unknown> };
    const cur = p.riderUuid ? riders.get(p.riderUuid) : undefined;
    if (!p.riderUuid || !cur) continue;
    before.set(e.seq, { ...cur });
    if (e.type === "RiderDeleted") riders.delete(p.riderUuid);
    else riders.set(p.riderUuid, { ...cur, ...pick(p.changes) });
  }
  return before;
}

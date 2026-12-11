import { create } from "zustand";
import type { RaceProps, RiderProps } from "@/types/types";
import { AuditLogService } from "@/services/auditLog/auditLogService";
import useRaceStore from "./racesStore";
import useRiderStore from "./ridersStore";
import { isLiveRace } from "@/services/live/liveBridge";
import type { SharedCheckInEvent } from "@/services/live/liveClient";

export type CheckInChangeKind = "status" | "bib" | "added" | "name" | "removed" | "category" | "details";

const ACTION: Record<CheckInChangeKind, string> = {
  status: "CHECKIN_STATUS",
  bib: "CHECKIN_BIB",
  added: "CHECKIN_RIDER_ADDED",
  name: "CHECKIN_NAME",
  removed: "CHECKIN_REMOVED",
  category: "CHECKIN_CATEGORY",
  details: "CHECKIN_DETAILS",
};
const KIND_OF_ACTION = Object.fromEntries(Object.entries(ACTION).map(([k, a]) => [a, k])) as Record<string, CheckInChangeKind>;
/** Rider edits made in CREATE → Riders and on the rider card (the same race audit log). */
const RIDER_EDITS = new Set(["ADD_RIDER", "EDIT_RIDER", "DELETE_RIDER"]);

interface RiderSnapshot {
  bibNumber?: number;
  firstName?: string;
  lastName?: string;
  category?: string;
  team?: string | null;
}
const fullNameOf = (r: RiderSnapshot) => `${r.lastName ?? ""} ${r.firstName ?? ""}`.trim();

/** One CREATE / rider-card audit entry -> what the organizer should hear about it. */
export function riderEditChanges(e: {
  action: string; timestamp: string; entityId?: string | number | null; before?: unknown; after?: unknown; by: string;
}): CheckInChange[] {
  const read = (v: unknown): RiderSnapshot => {
    if (typeof v !== "string") return (v ?? {}) as RiderSnapshot;
    try { return JSON.parse(v) as RiderSnapshot; } catch { return {}; }
  };
  const before = read(e.before);
  const after = read(e.after);
  const now = e.action === "DELETE_RIDER" ? before : after;
  const base = {
    timestamp: e.timestamp, wave: 0, by: e.by, bib: Number(now.bibNumber ?? e.entityId ?? 0),
    riderName: fullNameOf(now), category: now.category,
  };
  if (e.action === "ADD_RIDER") return [{ ...base, kind: "added", text: `Added to ${after.category ?? "the race"}` }];
  if (e.action === "DELETE_RIDER") return [{ ...base, kind: "removed", text: `Removed from ${before.category ?? "the race"}` }];
  const out: CheckInChange[] = [];
  if (before.bibNumber != null && after.bibNumber != null && before.bibNumber !== after.bibNumber)
    out.push({ ...base, kind: "bib", text: `Bib ${before.bibNumber} → ${after.bibNumber}` });
  if (fullNameOf(before) !== fullNameOf(after)) out.push({ ...base, kind: "name", text: `${fullNameOf(before)} → ${fullNameOf(after)}` });
  if (before.category !== after.category) out.push({ ...base, kind: "category", text: `${before.category ?? "—"} → ${after.category ?? "—"}` });
  if ("team" in before && "team" in after && (before.team ?? "") !== (after.team ?? ""))
    out.push({ ...base, kind: "details", text: `Club: ${before.team || "—"} → ${after.team || "—"}` });
  return out;
}

export interface CheckInChange {
  timestamp: string;
  kind: CheckInChangeKind;
  wave: number;
  bib: number;
  riderName: string;
  text: string;
  by: string;
  /** Phase 2: set on a bib renumbered at import because it was a duplicate. */
  importFix?: { originalBib: number; correctedBib: number; reason: string };
  /** Which rider (local id for a local race, uuid for a shared one) — Rider Details finds its note by it. */
  riderId?: number;
  riderUuid?: string;
  /** The rider's category: finds the wave of an entry logged without one (wave 0). */
  category?: string;
}

interface State {
  raceUuid: string | null;
  changes: CheckInChange[];
  load: (race: RaceProps) => Promise<void>;
}

/**
 * The changes the main commissaire reviews from the race timeline: status, bib
 * and added riders. They live in the race's audit log (so View Log shows them
 * too); this reads them back, newest first.
 */
export const useCheckInChanges = create<State>((set) => ({
  raceUuid: null,
  changes: [],
  load: async (race) => {
    // Shared race (0.3.3): the server's history: every judge's changes, on every device.
    // This device's own log only for a local race, or when the server can't be reached.
    if (isLiveRace(race.uuid)) {
      try {
        const live = await import("@/services/live/liveClient");
        const { events } = await live.team.checkInHistory(race.uuid);
        set({ raceUuid: race.uuid, changes: sharedCheckInChanges(events, race) });
        return;
      } catch {
        /* offline / older server: fall back to this device's log */
      }
    }
    const entries = await AuditLogService.readEntries(race).catch(() => []);
    const changes = entries
      .flatMap((e): CheckInChange[] => {
        if (RIDER_EDITS.has(e.action))
          return riderEditChanges({ action: e.action, timestamp: e.timestamp, entityId: e.entityId, before: e.before, after: e.after, by: e.performedBy.userName });
        if (!KIND_OF_ACTION[e.action]) return [];
        return [{
          timestamp: e.timestamp,
          kind: KIND_OF_ACTION[e.action],
          wave: Number(e.details.wave),
          bib: Number(e.details.bib),
          riderName: String(e.details.riderName ?? ""),
          text: String(e.details.text ?? ""),
          by: e.performedBy.userName,
          riderId: e.entityId != null && e.entityId !== "" ? Number(e.entityId) : undefined,
          ...(e.details.importFix ? { importFix: e.details.importFix as CheckInChange["importFix"] } : {}),
        }];
      })
      .reverse();
    set({ raceUuid: race.uuid, changes });
  },
}));

/** "2026-11-08" or "08/11/2026" -> "2026-11-08"; anything else -> null (no day filter). */
const isoDay = (d: string | undefined): string | null => {
  if (!d) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(d.trim());
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
};
const localDay = (iso: string) => {
  const t = new Date(iso);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

/**
 * The server's start-list events -> Check-In changes, newest first. Only race-day changes made
 * before the rider's wave went (the server filters on GO) (status at Check-In, bib, name, late entry), so setup edits days
 * before and DNF/DSQ during the race don't show as Check-In changes. Previous values are
 * followed through the events (a status starts as "standing").
 */
export function sharedCheckInChanges(events: SharedCheckInEvent[], race: Pick<RaceProps, "uuid" | "date">): CheckInChange[] {
  const riders = useRiderStore.getState().riders.filter((r) => r.raceUuid === race.uuid);
  const byUuid = new Map(riders.filter((r) => r.uuid).map((r) => [r.uuid!, r]));
  const day = isoDay(race.date);
  const status = new Map<string, string>();
  const bib = new Map<string, number>();
  const name = new Map<string, string>();
  const out: CheckInChange[] = [];
  for (const e of events) {
    const r = byUuid.get(e.riderUuid);
    const wave = e.heat ?? r?.heat ?? 0;
    const prevStatus = status.get(e.riderUuid) ?? "standing";
    const prevBib = bib.get(e.riderUuid);
    const prevName = name.get(e.riderUuid);
    const hasName = e.lastName != null || e.firstName != null;
    const fullName = hasName ? `${e.lastName ?? r?.lastName ?? ""} ${e.firstName ?? r?.firstName ?? ""}`.trim() : null;
    if (e.type === "RidersImported") {
      // A duplicate bib renumbered at import: shown whatever the day (imports happen before race day).
      if (typeof e.bibNumber === "number") bib.set(e.riderUuid, e.bibNumber);
      if (typeof e.bibNumber === "number" && typeof e.originalBib === "number") {
        out.push(importFixChange({
          timestamp: e.eventAt, wave: Number(wave), bib: e.bibNumber,
          riderName: fullName ?? (r ? `${r.lastName} ${r.firstName}` : ""), by: e.userName ?? "UNKNOWN",
          riderUuid: e.riderUuid, originalBib: e.originalBib, reason: e.reason ?? "Duplicate bib at import",
        }));
      }
      continue;
    }
    if (e.type === "StatusCorrection" && e.status) status.set(e.riderUuid, e.status === "running" ? "standing" : e.status);
    if (typeof e.bibNumber === "number") bib.set(e.riderUuid, e.bibNumber);
    if (fullName) name.set(e.riderUuid, fullName);
    // Who is on the start list (added, removed, moved) matters whenever it happened; status, bib
    // and name count from race day only (the server already left out what happened after GO).
    const early = !!day && localDay(e.eventAt) < day;
    const moved = e.type === "RiderEdited" && e.previousCategory !== undefined;
    if (early && e.type !== "RiderAdded" && e.type !== "RiderDeleted" && !moved) continue;
    const base = {
      timestamp: e.eventAt,
      wave: Number(wave),
      bib: typeof e.bibNumber === "number" ? e.bibNumber : r?.bibNumber ?? 0,
      riderName: fullName ?? (r ? `${r.lastName} ${r.firstName}` : ""),
      by: e.userName ?? "UNKNOWN",
      category: r?.category ?? e.category ?? undefined,
    };
    if (e.type === "RiderAdded") {
      out.push({ ...base, kind: "added", text: `Added to ${base.category ?? "the race"}` });
    } else if (e.type === "RiderDeleted") {
      out.push({ ...base, kind: "removed", text: `Removed from ${e.category ?? "the race"}` });
    } else if (e.type === "StatusCorrection") {
      const next = e.status === "running" ? "standing" : e.status ?? "";
      if (next !== prevStatus) out.push({ ...base, kind: "status", text: `${prevStatus} → ${next}` });
    } else {
      if (moved) out.push({ ...base, kind: "category", text: `${e.previousCategory ?? "—"} → ${e.category ?? "—"}` });
      if (early) continue;
      if (typeof e.bibNumber === "number" && e.bibNumber !== prevBib)
        out.push({ ...base, kind: "bib", text: prevBib != null ? `Bib ${prevBib} → ${e.bibNumber}` : `Bib → ${e.bibNumber}` });
      if (fullName && fullName !== prevName)
        out.push({ ...base, kind: "name", text: prevName ? `${prevName} → ${fullName}` : `Name → ${fullName}` });
    }
  }
  return out.reverse();
}

function importFixChange(c: {
  timestamp: string; wave: number; bib: number; riderName: string; by: string;
  riderUuid?: string; riderId?: number; originalBib: number; reason: string;
}): CheckInChange {
  return {
    timestamp: c.timestamp, kind: "bib", wave: c.wave, bib: c.bib, riderName: c.riderName, by: c.by,
    text: `Bib ${c.originalBib} → ${c.bib} at import (${c.reason.replace(/^Duplicate bib at import: /, "duplicate: ")})`,
    importFix: { originalBib: c.originalBib, correctedBib: c.bib, reason: c.reason },
    riderUuid: c.riderUuid, riderId: c.riderId,
  };
}

/** The import's renumbering note for one rider (newest), if any. */
export function importFixFor(changes: CheckInChange[], rider: Pick<RiderProps, "id" | "uuid">): CheckInChange | undefined {
  return changes.find((c) => c.importFix && ((rider.uuid && c.riderUuid === rider.uuid) || c.riderId === rider.id));
}

/**
 * Phase 2: audits the duplicate bibs renumbered at import on a LOCAL race (a shared race's
 * audit is the server's RidersImported event). One entry per rider, then ONE reload.
 */
export async function logImportBibCorrections(
  raceUuid: string,
  fixes: { rider: Pick<RiderProps, "id" | "uuid" | "bibNumber" | "firstName" | "lastName" | "heat">; originalBib: number; reason: string }[]
): Promise<void> {
  const race = useRaceStore.getState().races.find((r) => r.uuid === raceUuid);
  if (!race || fixes.length === 0) return;
  await Promise.all(fixes.map(({ rider, originalBib, reason }) => {
    const change = importFixChange({ timestamp: "", wave: Number(rider.heat ?? 0), bib: rider.bibNumber, riderName: "", by: "", originalBib, reason });
    return AuditLogService.log({
      race,
      action: ACTION.bib,
      screen: "Import",
      entityType: "rider",
      entityId: rider.id,
      before: { bibNumber: originalBib },
      after: { bibNumber: rider.bibNumber },
      details: {
        wave: rider.heat ?? 0, bib: rider.bibNumber, riderName: `${rider.lastName} ${rider.firstName}`,
        text: change.text, importFix: change.importFix, riderUuid: rider.uuid ?? null,
      },
    });
  }));
  await useCheckInChanges.getState().load(race);
}

/** A rider edited or removed on the rider card: into the race's audit log, like CREATE → Riders. */
export function logRiderCardEdit(action: "EDIT_RIDER" | "DELETE_RIDER", before: RiderProps, after?: Partial<RiderProps>): void {
  const race = useRaceStore.getState().races.find((r) => r.uuid === before.raceUuid);
  if (!race) return;
  const snapshot = (r: Partial<RiderProps>) => ({ bibNumber: r.bibNumber, firstName: r.firstName, lastName: r.lastName, category: r.category, team: r.team ?? null });
  void AuditLogService.log({
    race,
    action,
    screen: "RiderCard",
    entityType: "rider",
    entityId: before.bibNumber,
    before: snapshot(before),
    ...(after ? { after: snapshot({ ...before, ...after }) } : {}),
  }).then(() => useCheckInChanges.getState().load(race));
}

export function logCheckInChange(
  raceUuid: string,
  change: {
    kind: CheckInChangeKind;
    wave: number;
    rider: Pick<RiderProps, "id" | "bibNumber" | "firstName" | "lastName">;
    text: string;
    before?: unknown;
    after?: unknown;
  }
): void {
  const race = useRaceStore.getState().races.find((r) => r.uuid === raceUuid);
  if (!race) return;
  const { kind, wave, rider, text, before, after } = change;
  void AuditLogService.log({
    race,
    action: ACTION[kind],
    screen: "Check-In",
    entityType: "rider",
    entityId: rider.id,
    before,
    after,
    details: { wave, bib: rider.bibNumber, riderName: `${rider.lastName} ${rider.firstName}`, text },
  }).then(() => useCheckInChanges.getState().load(race));
}

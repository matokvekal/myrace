/**
 * The collector's ONLY contact with race data, and it is read-only (SELECTs): judge-recorded passages from race_events and the
 * wave states. Camera-registered laps (VISION) are not judge labels and are left out. Refused actions (duplicates and others) are
 * `applied = false` and never appear.
 */
import type { Db } from "../db/pool.js";
import type { CrossingEvent, Feed, RaceContext, RaceState } from "../../../src/shared/collect/dataset.js";

export const PAGE = 500;

interface Row {
  seq: string | number; actionId: string; eventAt: Date; userId: string | null; deviceId: string; clockCheck: string | null; heat: number | null;
  riderUuid: string; type: string; recovered: string | null; bib: number | null; cancelled: boolean; lap: number;
}

/** Judged crossings of one race: after a sequence (the feed), or by id (labels of stored observations), or all of them (export). */
export async function crossings(d: Db, raceUuid: string, q: { after?: number; upTo?: number; ids?: string[]; limit?: number } = {}): Promise<CrossingEvent[]> {
  const rows = await d.query<Row>(
    `WITH undone AS (
       SELECT payload->>'targetActionId' AS id FROM race_events WHERE "raceUuid" = $1 AND type = 'Undo' AND applied
     ), passages AS (
       SELECT e.seq, e.type, e."actionId", e."eventAt", e."userId", e."deviceId", e."clockCheck", e.heat, e.payload,
              (x.id IS NOT NULL) AS cancelled,
              -- the lap this passage completed: counted (not undone) passages of the rider before it, plus one
              1 + COALESCE(count(*) FILTER (WHERE x.id IS NULL) OVER (PARTITION BY e.payload->>'riderUuid' ORDER BY e."eventAt", e.seq ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS lap
       FROM race_events e LEFT JOIN undone x ON x.id = e."actionId"::text
       WHERE e."raceUuid" = $1 AND e.applied AND e.type IN ('AddLap', 'RiderFinished')
     )
     SELECT p.seq, p."actionId", p."eventAt", p."userId", p."deviceId", p."clockCheck", p.type, p.heat, p.payload->>'riderUuid' AS "riderUuid",
            p.payload->>'recovered' AS recovered, r."bibNumber" AS bib, p.cancelled, p.lap::int AS lap
     FROM passages p LEFT JOIN riders r ON r."raceUuid" = $1 AND r.uuid::text = p.payload->>'riderUuid'
     WHERE COALESCE(p.payload->>'source', '') <> 'camera' AND p.seq > $2 AND p.seq <= $3 AND ($4::text[] IS NULL OR p."actionId"::text = ANY($4::text[]))
     ORDER BY p.seq LIMIT $5`,
    [raceUuid, q.after ?? 0, q.upTo ?? Number.MAX_SAFE_INTEGER, q.ids ?? null, q.limit ?? 100_000],
  );
  return rows.map((r) => ({
    seq: Number(r.seq), crossingId: r.actionId, at: new Date(r.eventAt).getTime(), bib: r.bib, riderUuid: r.riderUuid, wave: r.heat, lap: Number(r.lap),
    judgeId: r.userId, judgeDeviceId: r.deviceId, // "Finish rider" is pressed in the rider window, not as the rider passes: never a clean label.
    estimated: r.recovered === "true" || r.type === "RiderFinished", clockSuspect: r.clockCheck !== null, cancelled: r.cancelled,
  }));
}

export async function raceState(d: Db, raceUuid: string): Promise<RaceState> {
  const race = await d.one<{ name: string; date: string | null; finalized: boolean }>(
    `SELECT name, date, EXISTS (SELECT 1 FROM official_versions v WHERE v."raceUuid" = r.uuid) AS finalized FROM races r WHERE uuid = $1`, [raceUuid]);
  const waves = await d.query<{ heat: number | null; status: string | null; startTime: string | null; startedAt: string | null; finishedAt: string | null }>(
    `SELECT heat, status, "startTime", "startedAt", "finishedAt" FROM categories WHERE "raceUuid" = $1 AND NOT ignored`, [raceUuid]);
  const ms = (v: string | number | null) => (v === null ? null : Number(v));
  return {
    name: race?.name ?? "", date: race?.date ?? null, finalized: race?.finalized ?? false,
    waves: waves.map((w) => ({ heat: w.heat, status: w.status, startTime: w.startTime, startedAt: ms(w.startedAt), finishedAt: ms(w.finishedAt) })),
  };
}

/** For the export: the eligible riders (bib, category, wave, no names), lap targets and the minimum lap time. */
export async function raceContext(d: Db, raceUuid: string): Promise<RaceContext> {
  const race = await d.one<{ minLapSeconds: number | null }>(`SELECT "minLapSeconds" FROM races WHERE uuid = $1`, [raceUuid]);
  const ms = (v: string | number | null) => (v === null ? null : Number(v));
  const categories = await d.query<{ name: string; heat: number | null; laps: number | null; startTime: string | null; startedAt: string | null; finishedAt: string | null }>(
    `SELECT name, heat, laps, "startTime", "startedAt", "finishedAt" FROM categories WHERE "raceUuid" = $1 AND NOT ignored ORDER BY heat, name`, [raceUuid]);
  const riders = await d.query<{ uuid: string; bibNumber: number | null; category: string; heat: number | null; status: string | null; lapsCounter: number }>(
    `SELECT uuid, "bibNumber", category, heat, status, "lapsCounter" FROM riders WHERE "raceUuid" = $1 ORDER BY "bibNumber"`, [raceUuid]);
  return {
    minLapSeconds: race?.minLapSeconds ?? null,
    categories: categories.map((c) => ({ name: c.name, wave: c.heat, laps: c.laps, startTime: c.startTime, startedAt: ms(c.startedAt), finishedAt: ms(c.finishedAt) })),
    riders: riders.map((r) => ({ riderKey: r.uuid, bib: r.bibNumber, category: r.category, wave: r.heat, status: r.status, lapsCompleted: r.lapsCounter })),
  };
}

/** Everything after `after`. The race's sequence is read first: each event up to it is already committed. */
export async function feed(d: Db, raceUuid: string, after: number): Promise<Feed> {
  const head = Number((await d.one<{ lastSeq: string | number }>(`SELECT "lastSeq" FROM races WHERE uuid = $1`, [raceUuid]))?.lastSeq ?? 0);
  const list = await crossings(d, raceUuid, { after, upTo: head, limit: PAGE });
  const more = list.length === PAGE;
  const lastSeq = more ? list[list.length - 1]!.seq : head;
  const undone = await d.query<{ id: string }>(
    `SELECT payload->>'targetActionId' AS id FROM race_events WHERE "raceUuid" = $1 AND type = 'Undo' AND applied AND seq > $2 AND seq <= $3`, [raceUuid, after, lastSeq]);
  return { serverTime: Date.now(), lastSeq, more, crossings: list, cancelled: undone.map((u) => u.id), race: await raceState(d, raceUuid) };
}

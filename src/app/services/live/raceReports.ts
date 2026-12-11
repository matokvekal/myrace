/**
 * Race report entries and final text. A race that is only on this phone keeps them here; when the
 * race is uploaded they move into the uploading account's queue and go to the server. A shared race
 * keeps them on the server; what is written without a connection waits in that queue (ids make
 * resending safe) and is never dropped. Nothing is ever sent under another account.
 */
import { isLiveRace, newActionId } from "./liveBridge";
import {
  accessFor, LiveApiError, team, useLiveStore,
  type ReportCorrection, type ReportEntry, type ReportFinal,
} from "./liveClient";
import { canManageSummary } from "../../../shared/race/access";

export type { ReportEntry, ReportFinal };
export interface ReportItem extends ReportEntry {
  /** Written or corrected here, not on the server yet; `error` is why the server refused it. */
  waiting?: boolean;
  error?: string;
}
export interface ReportState {
  entries: ReportItem[];
  final: ReportFinal;
  canAdd: boolean;
  canManage: boolean;
  /** Shared race, server not reached: what is shown is the last copy. */
  offline: boolean;
}
export type ReportText = Pick<ReportEntry, "rider" | "location" | "body">;

type Op = { opId: string; error?: string } & (
  | { kind: "add"; entry: ReportEntry }
  | { kind: "correct"; id: string; correction: ReportCorrection }
  | { kind: "include"; id: string; included: boolean }
  | { kind: "final"; final: ReportFinal }
);

const EMPTY: ReportFinal = { comments: "", summary: "" };
type Stored = Pick<ReportState, "entries" | "final" | "canAdd" | "canManage">;
type Local = { entries: ReportEntry[]; final: ReportFinal };

function read<V>(key: string, fallback: V): V {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as V) ?? fallback;
  } catch {
    return fallback;
  }
}
const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

const localKey = (race: string) => `commissaire.report.${race}`;
const userId = () => useLiveStore.getState().user?.id ?? "";
const queueKey = (race: string, user = userId()) => `commissaire.report.queue.${user}.${race}`;
const cacheKey = (race: string) => `commissaire.report.cache.${userId()}.${race}`;

const readLocal = (race: string): Local => read<Local>(localKey(race), { entries: [], final: EMPTY });
const readQueue = (race: string) => read<Op[]>(queueKey(race), []);
const enqueue = (race: string, ...ops: Op[]) => write(queueKey(race), [...readQueue(race), ...ops]);

const text = (x: ReportText): ReportText => ({ rider: x.rider, location: x.location, body: x.body });

/**
 * The report of a race that was just uploaded: its entries (first wording, then each correction in
 * order, so the history survives), the chosen ones and the final text.
 */
function adoptLocal(race: string): void {
  if (!userId() || !localStorage.getItem(localKey(race))) return;
  const local = readLocal(race);
  const ops: Op[] = [];
  for (const e of local.entries) {
    const versions = [...(e.history ?? []), { ...text(e), replacedAt: "", editId: "" }];
    ops.push({ opId: newActionId(), kind: "add", entry: { ...e, ...text(versions[0]), included: false, history: [] } });
    for (let i = 1; i < versions.length; i++) {
      const before = versions[i - 1];
      ops.push({
        opId: newActionId(), kind: "correct", id: e.id,
        correction: { ...text(versions[i]), editId: before.editId!, editedAt: before.replacedAt },
      });
    }
    if (e.included) ops.push({ opId: newActionId(), kind: "include", id: e.id, included: true });
  }
  if (local.final.comments || local.final.summary) ops.push({ opId: newActionId(), kind: "final", final: local.final });
  enqueue(race, ...ops); // first the queue, then forget the local copy
  localStorage.removeItem(localKey(race));
}

async function send(race: string, op: Op): Promise<void> {
  if (op.kind === "add") {
    const { id, rider, location, body, recordedAt } = op.entry;
    await team.addReport(race, { id, rider, location, body, recordedAt });
  } else if (op.kind === "correct") await team.correctReport(race, op.id, op.correction);
  else if (op.kind === "include") await team.includeReport(race, op.id, op.included);
  else await team.saveReportFinal(race, op.final);
}

/** Sends what is waiting, oldest first. Stops without a connection; a refusal stays with its reason. */
async function flush(race: string): Promise<void> {
  const user = userId();
  const key = queueKey(race, user);
  for (const op of read<Op[]>(key, [])) {
    if (userId() !== user) return;
    try {
      await send(race, op);
      write(key, read<Op[]>(key, []).filter((x) => x.opId !== op.opId));
    } catch (e) {
      if (!(e instanceof LiveApiError) || e.status === 0) return;
      write(key, read<Op[]>(key, []).map((x) => (x.opId === op.opId ? { ...x, error: e.message } : x)));
    }
  }
}

const running = new Map<string, Promise<void>>();
/** Uploads whatever this race still has waiting. No request when nothing waits. */
export function syncReport(race: string): Promise<void> {
  if (!isLiveRace(race) || !userId()) return Promise.resolve();
  const key = queueKey(race);
  const current = running.get(key);
  if (current) return current.then(() => syncReport(race));
  adoptLocal(race);
  if (!readQueue(race).length) return Promise.resolve();
  const run = flush(race).finally(() => running.delete(key));
  running.set(key, run);
  return run;
}

/** The server's copy with what still waits on this phone laid over it. */
function overlay(race: string, stored: Stored): Pick<ReportState, "entries" | "final"> {
  const entries: ReportItem[] = stored.entries.map((e) => ({ ...e }));
  let final = stored.final;
  for (const op of readQueue(race)) {
    if (op.kind === "final") final = op.final;
    else if (op.kind === "add") {
      if (!entries.some((e) => e.id === op.entry.id)) entries.push({ ...op.entry, waiting: true, error: op.error });
    } else {
      const entry = entries.find((e) => e.id === op.id);
      if (!entry) continue;
      if (op.kind === "include") entry.included = op.included;
      else Object.assign(entry, text(op.correction), { editedAt: op.correction.editedAt, waiting: true, error: op.error });
    }
  }
  return { entries, final };
}

export async function loadReport(race: string): Promise<ReportState> {
  if (!isLiveRace(race)) {
    const local = readLocal(race);
    const entries = local.entries.map((e) => ({ ...e, mine: true, history: e.history ?? [] }));
    return { entries, final: local.final, canAdd: true, canManage: true, offline: false };
  }
  await syncReport(race);
  let stored: Stored;
  let offline = false;
  try {
    const r = await team.reports(race);
    stored = { entries: r.entries, final: r.final ?? EMPTY, canAdd: r.canAdd, canManage: r.canManage };
    write(cacheKey(race), stored);
  } catch (e) {
    if (e instanceof LiveApiError && e.status !== 0) throw e;
    offline = true;
    const access = accessFor(race);
    const works = !access || access.isOwner || access.roles.some((x) => x !== "viewer");
    stored = read<Stored>(cacheKey(race), { entries: [], final: EMPTY, canAdd: works, canManage: canManageSummary(access) });
  }
  return { ...stored, ...overlay(race, stored), offline };
}

export async function addReport(race: string, input: ReportText): Promise<void> {
  const entry: ReportEntry = {
    id: newActionId(),
    authorName: useLiveStore.getState().user?.name ?? "",
    rider: input.rider.trim(),
    location: input.location.trim(),
    body: input.body.trim(),
    recordedAt: new Date().toISOString(),
    included: false,
    mine: true,
    history: [],
  };
  if (!isLiveRace(race)) {
    const local = readLocal(race);
    write(localKey(race), { ...local, entries: [...local.entries, entry] });
    return;
  }
  enqueue(race, { opId: newActionId(), kind: "add", entry });
  await syncReport(race);
}

/** The author's correction; the wording it replaces is kept. */
export async function correctReport(race: string, id: string, input: ReportText): Promise<void> {
  const next = { rider: input.rider.trim(), location: input.location.trim(), body: input.body.trim() };
  const editId = newActionId();
  const editedAt = new Date().toISOString();
  if (!isLiveRace(race)) {
    const local = readLocal(race);
    write(localKey(race), {
      ...local,
      entries: local.entries.map((e) =>
        e.id !== id || (e.rider === next.rider && e.location === next.location && e.body === next.body)
          ? e
          : { ...e, ...next, editedAt, history: [...(e.history ?? []), { ...text(e), replacedAt: editedAt, editId }] },
      ),
    });
    return;
  }
  enqueue(race, { opId: newActionId(), kind: "correct", id, correction: { ...next, editId, editedAt } });
  await syncReport(race);
}

/** A newer choice replaces one still waiting, so an old one can't be sent over it later. */
const dropQueued = (race: string, match: (op: Op) => boolean) => write(queueKey(race), readQueue(race).filter((op) => !match(op)));

export async function setIncluded(race: string, id: string, included: boolean): Promise<void> {
  if (isLiveRace(race)) {
    await team.includeReport(race, id, included);
    dropQueued(race, (op) => op.kind === "include" && op.id === id);
    return;
  }
  const local = readLocal(race);
  write(localKey(race), { ...local, entries: local.entries.map((e) => (e.id === id ? { ...e, included } : e)) });
}

export async function saveFinal(race: string, final: ReportFinal): Promise<void> {
  if (isLiveRace(race)) {
    await team.saveReportFinal(race, final);
    dropQueued(race, (op) => op.kind === "final");
    return;
  }
  write(localKey(race), { ...readLocal(race), final });
}

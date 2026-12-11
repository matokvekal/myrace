/**
 * Race report entries and final text. A race that is only on this phone keeps them here. A shared
 * race keeps them on the server; an entry written without a connection waits in a per-account queue
 * (its id makes resending safe) and is never dropped. Nothing is ever sent under another account.
 */
import { isLiveRace, newActionId } from "./liveBridge";
import { accessFor, LiveApiError, team, useLiveStore, type ReportEntry, type ReportFinal } from "./liveClient";
import { canManageSummary } from "../../../shared/race/access";

export type { ReportEntry, ReportFinal };
export interface ReportItem extends ReportEntry {
  /** Written here, not on the server yet; `error` is why the server refused it. */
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

const EMPTY: ReportFinal = { comments: "", summary: "" };
type Stored = Pick<ReportState, "entries" | "final" | "canAdd" | "canManage">;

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

const readLocal = (race: string) => read(localKey(race), { entries: [] as ReportItem[], final: EMPTY });

/** Sends what is waiting, oldest first. Stops without a connection; a refusal stays with its reason. */
async function flush(race: string): Promise<void> {
  const user = userId();
  const key = queueKey(race, user);
  for (const entry of read<ReportItem[]>(key, [])) {
    if (userId() !== user) return;
    try {
      await team.addReport(race, { id: entry.id, rider: entry.rider, location: entry.location, body: entry.body, recordedAt: entry.recordedAt });
      write(key, read<ReportItem[]>(key, []).filter((e) => e.id !== entry.id));
    } catch (e) {
      if (!(e instanceof LiveApiError) || e.status === 0) return;
      write(key, read<ReportItem[]>(key, []).map((x) => (x.id === entry.id ? { ...x, error: e.message } : x)));
    }
  }
}

export async function loadReport(race: string): Promise<ReportState> {
  if (!isLiveRace(race)) return { ...readLocal(race), canAdd: true, canManage: true, offline: false };
  await flush(race);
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
  const sent = new Set(stored.entries.map((e) => e.id));
  const waiting = read<ReportItem[]>(queueKey(race), []).filter((e) => !sent.has(e.id)).map((e) => ({ ...e, waiting: true }));
  return { ...stored, entries: [...stored.entries, ...waiting], offline };
}

export async function addReport(race: string, input: { rider: string; location: string; body: string }): Promise<void> {
  const entry: ReportItem = {
    id: newActionId(),
    authorName: useLiveStore.getState().user?.name ?? "",
    rider: input.rider.trim(),
    location: input.location.trim(),
    body: input.body.trim(),
    recordedAt: new Date().toISOString(),
    included: false,
  };
  if (!isLiveRace(race)) {
    const local = readLocal(race);
    write(localKey(race), { ...local, entries: [...local.entries, entry] });
    return;
  }
  write(queueKey(race), [...read<ReportItem[]>(queueKey(race), []), entry]);
  await flush(race);
}

export async function setIncluded(race: string, id: string, included: boolean): Promise<void> {
  if (isLiveRace(race)) {
    await team.includeReport(race, id, included);
    return;
  }
  const local = readLocal(race);
  write(localKey(race), { ...local, entries: local.entries.map((e) => (e.id === id ? { ...e, included } : e)) });
}

export async function saveFinal(race: string, final: ReportFinal): Promise<void> {
  if (isLiveRace(race)) {
    await team.saveReportFinal(race, final);
    return;
  }
  write(localKey(race), { ...readLocal(race), final });
}

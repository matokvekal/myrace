import React from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

/**
 * TASK-016: GO saved the race, then each category, then the riders, in separate transactions. A reload in
 * between left a category "running" with nobody on course, and that start could not be given again.
 *
 * Here the app "dies" at every database write of a start, one at a time. What is on disk afterwards must be
 * either the start group not started at all, or fully started: wave, race, categories, riders and (on a shared
 * race) the Actions waiting to be sent.
 */
vi.mock("socket.io-client", () => ({ io: vi.fn(() => ({ on: vi.fn(), off: vi.fn(), connected: false, emit: vi.fn(), disconnect: vi.fn() })) }));
vi.mock("react-toastify", () => ({ toast: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), success: vi.fn() } }));
// The stores' background persist writes are not awaited by anyone: a simulated "app closed" there is not a test error.
vi.mock("@/stores/indexDb/categoryStorageAdapter", async (original) => {
  const real = (await original<{ default: () => import("zustand/middleware").PersistStorage<unknown> }>()).default;
  return { default: () => { const a = real(); return { ...a, setItem: (...x: Parameters<typeof a.setItem>) => Promise.resolve(a.setItem(...x)).catch(() => undefined) }; } };
});
vi.mock("@/stores/indexDb/raceStorageAdapter", async (original) => {
  const real = (await original<{ default: () => import("zustand/middleware").PersistStorage<unknown> }>()).default;
  return { default: () => { const a = real(); return { ...a, setItem: (...x: Parameters<typeof a.setItem>) => Promise.resolve(a.setItem(...x)).catch(() => undefined) }; } };
});

import useRiderStore from "@/stores/ridersStore";
import useCategoryStore from "@/stores/categoryStore";
import useRaceStore from "@/stores/racesStore";
import { initIndexedDB } from "@/stores/indexDb/indexedDbHelper";
import { makeCategory, makeRider } from "@/test/factories";
import { LIVE_LINKS_KEY } from "@/services/live/liveBridge";
import type { CategoryProps, RaceProps, RiderProps } from "@/types/types";
import StartManager from "../StartManager";
import { commitWaveStart } from "../commitWaveStart";

const SERVER = "00000000-0000-4000-8000-00000000a016";
const settle = (ms = 120) => new Promise((r) => setTimeout(r, ms));
let run = 0;

async function readDisk(local: string) {
  const db = await initIndexedDB();
  const [races, categories, riders, outbox] = await Promise.all([db.getAll("races"), db.getAll("categories"), db.getAll("riders"), db.getAll("live_outbox")]);
  db.close();
  return {
    race: (races as RaceProps[]).find((r) => r.uuid === local)!,
    categories: (categories as CategoryProps[]).filter((c) => c.raceUuid === local),
    riders: (riders as RiderProps[]).filter((r) => r.raceUuid === local),
    actions: (outbox as { localRaceUuid: string; createdAt: number; action: { type: string } }[])
      .filter((e) => e.localRaceUuid === local)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((e) => e.action.type),
  };
}

/** Two categories of one start (no saved wave: it comes from the start time), plus a DNS rider. */
async function seed(shared: boolean) {
  const local = `atomic-start-${++run}`;
  const base = run * 1000;
  const race = { id: base, uuid: local, name: "Atomic", date: "2026-12-05", status: "upcoming" } as RaceProps;
  const categories = ["Elite", "Masters"].map((name, i) =>
    makeCategory({ id: base + 1 + i, uuid: crypto.randomUUID(), raceUuid: local, name, heat: 0, laps: 3, startTime: "09:00", status: "upcoming" }));
  const riders = [1, 2, 3, 4, 5].map((i) =>
    makeRider({ id: base + 100 + i, uuid: crypto.randomUUID(), raceUuid: local, category: i <= 2 ? "Elite" : "Masters", heat: 0, bibNumber: i, checked: true, status: i === 5 ? "DNS" : "standing" }));
  const db = await initIndexedDB();
  await db.clear("live_outbox");
  await db.put("races", race);
  for (const c of categories) await db.put("categories", c);
  for (const r of riders) await db.put("riders", r);
  db.close();
  if (shared) localStorage.setItem(LIVE_LINKS_KEY, JSON.stringify({ [local]: { serverRaceUuid: SERVER, lastSeq: 0, linkedAt: "" } }));
  useRaceStore.setState({ races: [race] });
  useCategoryStore.setState({ categories });
  useRiderStore.setState({ riders, lastFetchedRaceUuid: local });
  await settle();
  return local;
}

/** From the `dieAt`-th write on, every write fails, as if the app had been closed there. */
function killAtWrite(dieAt: number) {
  let writes = 0;
  const real = IDBObjectStore.prototype.put;
  const spy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
    if (++writes >= dieAt) throw new DOMException("app closed", "AbortError");
    return real.apply(this, args);
  });
  return { writes: () => writes, restore: () => spy.mockRestore() };
}

async function go(local: string) {
  const categories = useCategoryStore.getState().categories.filter((c) => c.raceUuid === local) as CategoryProps[];
  render(
    <MemoryRouter>
      <StartManager raceUuid={local} waveNum={1} categories={categories} simple />
    </MemoryRouter>,
  );
  await userEvent.setup().click(await screen.findByTestId("start-all"));
  await settle(200);
}

type Disk = Awaited<ReturnType<typeof readDisk>>;

/** "not started" | "started"; anything in between is a description of what is broken. */
function stateOf(d: Disk, shared: boolean): string {
  const running = d.categories.filter((c) => c.status === "running").length;
  const onCourse = d.riders.filter((r) => r.raceStatus === "running" && !!r.timeStartRace).length;
  const sent = d.actions.includes("WaveStarted");
  if (running === 0 && onCourse === 0 && d.race.status === "upcoming" && !sent) return "not started";
  const dns = d.riders.find((r) => r.status === "DNS")!;
  const complete =
    running === 2 && onCourse === 4 && dns.raceStatus !== "running" && d.race.status === "running" &&
    d.categories.every((c) => c.heat === 1) && (!shared || sent);
  return complete ? "started" : `BROKEN: ${running}/2 categories running, ${onCourse}/4 riders on course, race ${d.race.status}, queued [${d.actions}]`;
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); })); // offline throughout
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe.each([
  ["a local race", false],
  ["a shared race, offline", true],
])("GO is all or nothing: %s", (_name, shared) => {
  beforeEach(async () => {
    if (!shared) return;
    vi.stubEnv("VITE_SERVER_URL", "http://server.test");
    localStorage.setItem("commissaire.live.session", JSON.stringify({ accessToken: "a", refreshToken: "r", user: { id: "owner-1", email: "o@x.test", name: "O", identities: [] } }));
    const live = await import("@/services/live/liveClient");
    live.useLiveStore.setState({ access: {} });
    live.startLive();
  });

  it("an uninterrupted start leaves wave, categories, riders and queue consistent, on disk and in memory", async () => {
    const local = await seed(shared);
    await go(local);
    const disk = await readDisk(local);
    expect(stateOf(disk, shared)).toBe("started");
    expect(disk.categories.map((c) => c.riders).sort()).toEqual([2, 2]);
    expect(disk.actions).toEqual(shared ? ["CategoryEdited", "CategoryEdited", "WaveStarted"] : []);
    const memory = useRiderStore.getState().riders.filter((r) => r.raceUuid === local);
    expect(memory.filter((r) => r.raceStatus === "running")).toHaveLength(4);
    expect(useCategoryStore.getState().categories.filter((c) => c.raceUuid === local).map((c) => c.status)).toEqual(["running", "running"]);
  });

  it("interrupted at any write: the start group is not started or fully started, never half", async () => {
    const broken: string[] = [];
    for (let dieAt = 1; dieAt <= 40; dieAt++) {
      const local = await seed(shared);
      const kill = killAtWrite(dieAt);
      await go(local);
      kill.restore();
      cleanup();
      const disk = await readDisk(local);
      const state = stateOf(disk, shared);
      if (state.startsWith("BROKEN")) broken.push(`write ${dieAt}: ${state}`);
      // The screen never shows a start that the device did not save.
      const shown = useCategoryStore.getState().categories.some((c) => c.raceUuid === local && c.status === "running");
      if (state === "not started" && shown) broken.push(`write ${dieAt}: shown as running, not saved`);
      if (kill.writes() < dieAt) break; // the whole start went through before this point
    }
    expect(broken).toEqual([]);
  }, 60_000);

  it("a start that cannot be saved says so and can be given again", async () => {
    const local = await seed(shared);
    const kill = killAtWrite(1);
    await go(local);
    kill.restore();
    expect(await screen.findByText(/Nothing was started/)).toBeTruthy();
    expect(stateOf(await readDisk(local), shared)).toBe("not started");
    cleanup();
    await go(local);
    expect(stateOf(await readDisk(local), shared)).toBe("started");
  });

  it("two GOs at once (double tap, countdown) start the group once", async () => {
    const local = await seed(shared);
    const ids = useCategoryStore.getState().categories.filter((c) => c.raceUuid === local).map((c) => c.id);
    const request = (startClock: string) => ({
      raceUuid: local, categoryIds: ids, fallback: [], fallbackWave: 1, overlap: false, startClock, closeOut: (r: RiderProps) => r,
    });
    await Promise.all([commitWaveStart(request("09:00:00")), commitWaveStart(request("09:00:07"))]);
    await settle();
    const disk = await readDisk(local);
    expect(stateOf(disk, shared)).toBe("started");
    expect(new Set(disk.riders.filter((r) => r.raceStatus === "running").map((r) => r.timeStartRace))).toEqual(new Set(["09:00:00"]));
    expect(disk.actions.filter((a) => a === "WaveStarted")).toHaveLength(shared ? 1 : 0);
  });

  it("a rider changed while the start is being saved keeps the change AND the GO", async () => {
    const local = await seed(shared);
    const ids = useCategoryStore.getState().categories.filter((c) => c.raceUuid === local).map((c) => c.id);
    const real = IDBObjectStore.prototype.put;
    let touched = false;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
      const request = real.apply(this, args);
      if (!touched && this.name === "riders") {
        touched = true;
        // Another change reaches the store between the start's read and its save (no await in a real device either).
        useRiderStore.setState((s) => ({ riders: s.riders.map((r) => (r.raceUuid === local && r.bibNumber === 1 ? { ...r, comment: "late" } : r)) }));
      }
      return request;
    });
    await commitWaveStart({ raceUuid: local, categoryIds: ids, fallback: [], fallbackWave: 1, overlap: false, startClock: "09:00:00", closeOut: (r) => r });
    vi.restoreAllMocks();
    await settle();
    const disk = (await readDisk(local)).riders.find((r) => r.bibNumber === 1)!;
    const memory = useRiderStore.getState().riders.find((r) => r.raceUuid === local && r.bibNumber === 1)!;
    for (const r of [disk, memory]) expect([r.comment, r.raceStatus, r.timeStartRace]).toEqual(["late", "running", "09:00:00"]);
  });
});

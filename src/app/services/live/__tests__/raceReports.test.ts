/** Race report storage: a local race keeps it on the phone; a shared race queues what it can't send. */
import { describe, it, expect, beforeEach, vi } from "vitest";

const s = vi.hoisted(() => ({
  shared: true,
  user: "u1",
  server: [] as { id: string; body: string }[],
  fail: null as null | { status: number; message: string },
  access: null as unknown,
}));

vi.mock("../liveBridge", () => ({ isLiveRace: () => s.shared, newActionId: () => globalThis.crypto.randomUUID() }));
vi.mock("../liveClient", () => {
  class LiveApiError extends Error {
    constructor(public status: number, public code: string, message: string) {
      super(message);
    }
  }
  const check = () => {
    if (s.fail) throw new LiveApiError(s.fail.status, "x", s.fail.message);
  };
  return {
    LiveApiError,
    accessFor: () => s.access,
    useLiveStore: { getState: () => ({ user: { id: s.user, name: "Dana" } }) },
    team: {
      addReport: async (_race: string, entry: { id: string; body: string }) => {
        check();
        s.server.push(entry);
      },
      reports: async () => {
        check();
        return { entries: s.server.map((e) => ({ ...e, authorName: "Dana", rider: "", location: "", recordedAt: "2027-01-01T10:00:00.000Z", included: false })), final: null, canAdd: true, canManage: false };
      },
      includeReport: vi.fn(),
      saveReportFinal: vi.fn(),
    },
  };
});

import { addReport, loadReport, saveFinal, setIncluded } from "../raceReports";

const entry = (body: string) => ({ rider: " 12 ", location: "", body });

beforeEach(() => {
  localStorage.clear();
  Object.assign(s, { shared: true, user: "u1", server: [], fail: null, access: null });
});

describe("race report storage", () => {
  it("a local race keeps entries, choices and the summary on the phone", async () => {
    s.shared = false;
    await addReport("r1", entry("Fall at the bridge"));
    const first = await loadReport("r1");
    expect(first).toMatchObject({ canAdd: true, canManage: true });
    expect(first.entries[0]).toMatchObject({ rider: "12", body: "Fall at the bridge", included: false });
    await setIncluded("r1", first.entries[0].id, true);
    await saveFinal("r1", { comments: "Dry", summary: "Fine" });
    const next = await loadReport("r1");
    expect(next.entries[0].included).toBe(true);
    expect(next.final).toEqual({ comments: "Dry", summary: "Fine" });
    expect(s.server).toEqual([]);
  });

  it("without a connection the entry waits, and is sent once when it returns", async () => {
    s.fail = { status: 0, message: "offline" };
    await addReport("r1", entry("Wrong turn"));
    const offline = await loadReport("r1");
    expect(offline.offline).toBe(true);
    expect(offline.entries).toEqual([expect.objectContaining({ body: "Wrong turn", waiting: true })]);

    s.fail = null;
    expect((await loadReport("r1")).entries).toHaveLength(1);
    await loadReport("r1");
    expect(s.server).toHaveLength(1);
  });

  it("a refused entry stays with the reason", async () => {
    s.fail = { status: 403, message: "Your role in this race does not allow adding reports" };
    await addReport("r1", entry("Note"));
    s.fail = null;
    const queue = JSON.parse(localStorage.getItem("commissaire.report.queue.u1.r1")!);
    expect(queue[0].error).toContain("does not allow");
  });

  it("waiting entries are never sent under another account", async () => {
    s.fail = { status: 0, message: "offline" };
    await addReport("r1", entry("Mine"));
    s.fail = null;
    s.user = "u2";
    expect((await loadReport("r1")).entries).toEqual([]);
    expect(s.server).toEqual([]);
  });

  it("offline with nothing cached, a viewer is not offered the form", async () => {
    s.fail = { status: 0, message: "offline" };
    s.access = { isOwner: false, roles: ["viewer"], screens: {}, waves: null, categories: null };
    expect(await loadReport("r1")).toMatchObject({ canAdd: false, canManage: false });
  });
});

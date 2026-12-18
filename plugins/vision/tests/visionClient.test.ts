import { describe, expect, it } from "vitest";
import { answerEvidence, ObservationQueue, sendHeartbeat, type FetchLike, type WireObservation } from "../sync/visionClient";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const link = { baseUrl: "https://x.test", raceUuid: "r", token: "t" };
const ob = (id: string, t = 1): WireObservation => ({ id, cameraId: "c", trackId: 1, capturedAt: t, uncertaintyMs: 50, estimated: false, wave: null, reads: [], confidence: null, hasEvidence: true });
const ok: FetchLike = async () => ({ ok: true, status: 200, json: async () => ({}) });

describe("offline queue", () => {
  it("keeps what could not be sent, sends it later in order, and survives a reload", async () => {
    const s = mem();
    const q = new ObservationQueue(s);
    q.put(ob("a", 1)); q.put(ob("b", 2));
    expect(await q.flush(link, async () => { throw new Error("offline"); })).toBe(0);
    expect(new ObservationQueue(s).length).toBe(2); // a new page load sees them
    const bodies: string[] = [];
    expect(await new ObservationQueue(s).flush(link, async (_u, i) => { bodies.push(String(i.body)); return { ok: true, status: 201, json: async () => ({}) }; })).toBe(2);
    expect(JSON.parse(bodies[0]!).observations.map((o: WireObservation) => o.id)).toEqual(["a", "b"]);
    expect(new ObservationQueue(s).length).toBe(0);
  });
  it("a later read of the same crossing replaces the earlier entry; a server refusal keeps the rest", async () => {
    const q = new ObservationQueue(mem());
    q.put(ob("a")); q.put({ ...ob("a"), uncertaintyMs: 10 });
    expect(q.length).toBe(1);
    expect(await q.flush(link, async () => ({ ok: false, status: 500, json: async () => ({}) }))).toBe(0);
    expect(q.length).toBe(1);
  });
  it("caps the queue, counting what it had to drop", () => {
    const q = new ObservationQueue(mem(), "k", 3);
    for (let i = 0; i < 5; i++) q.put(ob(String(i)));
    expect(q.length).toBe(3);
    expect(q.dropped).toBe(2);
  });
  it("a full storage never throws", () => {
    const q = new ObservationQueue({ getItem: () => null, setItem: () => { throw new Error("quota"); } });
    expect(() => q.put(ob("a"))).not.toThrow();
  });
});

describe("queue and refusals", () => {
  it("one observation the server refuses for its content does not block the others", async () => {
    const q = new ObservationQueue(mem());
    q.put(ob("good1")); q.put(ob("bad")); q.put(ob("good2"));
    const f: FetchLike = async (_u, i) => {
      const ids = (JSON.parse(String(i.body)).observations as WireObservation[]).map((x) => x.id);
      return ids.includes("bad") ? { ok: false, status: 400, json: async () => ({}) } : { ok: true, status: 201, json: async () => ({}) };
    };
    expect(await q.flush(link, f)).toBe(2);
    expect(q.length).toBe(0);
    expect(q.rejected).toBe(1);
  });
  it("server trouble keeps everything; a later, fuller read replaces the earlier one", async () => {
    const q = new ObservationQueue(mem());
    q.put(ob("a"));
    expect(await q.flush(link, async () => ({ ok: false, status: 503, json: async () => ({}) }))).toBe(0);
    q.put({ ...ob("a"), reads: [{ model: "m", bib: "12", confidence: 0.9, reads: 3 }] });
    const bodies: string[] = [];
    await q.flush(link, async (_u, i) => { bodies.push(String(i.body)); return { ok: true, status: 201, json: async () => ({}) }; });
    expect(JSON.parse(bodies[0]!).observations[0].reads[0].bib).toBe("12");
  });
});

describe("heartbeat and evidence", () => {
  const hb = { cameraId: "c", name: "n", role: "front" as const, position: "", evidenceCamera: true, models: [], health: {} };
  it("reports the licence limit and the open evidence requests, and never throws offline", async () => {
    const limit = await sendHeartbeat(link, hb, async () => ({ ok: false, status: 409, json: async () => ({ error: { code: "camera_limit" } }) }));
    expect(limit).toMatchObject({ ok: false, limit: true });
    const good = await sendHeartbeat(link, hb, async () => ({ ok: true, status: 200, json: async () => ({ mode: "COMMISSAIRE_ONLY", evidenceRequests: [{ id: "q", observationId: "o" }] }) }));
    expect(good.evidenceRequests).toHaveLength(1);
    expect(await sendHeartbeat(link, hb, async () => { throw new Error("offline"); })).toMatchObject({ ok: false, status: 0 });
  });
  it("answers with the photo, or 'unavailable' when it was cleaned up", async () => {
    const urls: string[] = [];
    const f: FetchLike = async (u) => { urls.push(u); return { ok: true, status: 200, json: async () => ({}) }; };
    const n = await answerEvidence(link, "c", [{ id: "q1", observationId: "has" }, { id: "q2", observationId: "gone" }], async (id) => (id === "has" ? new Blob(["x"]) : null), f);
    expect(n).toBe(2);
    expect(urls[0]).not.toContain("unavailable");
    expect(urls[1]).toContain("unavailable=1");
    expect(await answerEvidence(link, "c", [{ id: "q", observationId: "o" }], async () => { throw new Error("db"); }, ok)).toBe(1);
  });
});

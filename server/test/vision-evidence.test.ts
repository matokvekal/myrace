import { describe, expect, it } from "vitest";
import { EvidenceBroker, MAX_IMAGE_BYTES, MAX_PER_RACE, TTL_MS } from "../src/vision/evidence";
import { countsAsLive, healthOf } from "../../src/shared/vision/models";
import { heartbeatBody } from "../src/vision/cameras";
import { observationsBody } from "../src/vision/observations";

const ids = { race: "r1", obs: "o1", cam: "c1" };
describe("temporary evidence transfer", () => {
  it("pending until the camera answers, then ready; the image is held only in memory and expires", () => {
    let t = 0;
    const b = new EvidenceBroker(() => t);
    const r = b.request(ids.race, ids.obs, ids.cam, "judge") as { id: string };
    expect(b.status(ids.race, r.id).state).toBe("pending");
    expect(b.pendingFor(ids.race, ids.cam)).toEqual([{ id: r.id, observationId: ids.obs }]);
    expect(b.fulfil(ids.race, ids.cam, r.id, Buffer.from("jpg"))).toBe(true);
    expect(b.status(ids.race, r.id)).toMatchObject({ state: "ready" });
    t = TTL_MS + 1;
    expect(b.status(ids.race, r.id).state).toBe("expired");
    expect(b.size()).toBe(0);
  });
  it("asking twice for one crossing is one request; another race or camera cannot read or answer it", () => {
    const b = new EvidenceBroker();
    const a = b.request(ids.race, ids.obs, ids.cam, "j1") as { id: string };
    expect((b.request(ids.race, ids.obs, ids.cam, "j2") as { id: string }).id).toBe(a.id);
    expect(b.status("other-race", a.id).state).toBe("expired");
    expect(b.fulfil(ids.race, "other-camera", a.id, Buffer.from("x"))).toBe(false);
    expect(b.fulfil("other-race", ids.cam, a.id, Buffer.from("x"))).toBe(false);
  });
  it("the camera can say it no longer has the photo; oversize images and floods are refused", () => {
    const b = new EvidenceBroker();
    const a = b.request(ids.race, ids.obs, ids.cam, "j") as { id: string };
    expect(b.fulfil(ids.race, ids.cam, a.id, Buffer.alloc(MAX_IMAGE_BYTES + 1))).toBe(false);
    expect(b.fulfil(ids.race, ids.cam, a.id, null)).toBe(true);
    expect(b.status(ids.race, a.id).state).toBe("unavailable");
    for (let i = 0; i < MAX_PER_RACE; i++) b.request("flood", `o${i}`, "c", "j");
    expect(b.request("flood", "one-more", "c", "j")).toEqual({ error: "busy" });
  });
});

describe("camera health and bodies", () => {
  it("green, amber, red from the heartbeat age; red cameras do not use a licence slot", () => {
    expect([healthOf(5_000), healthOf(30_000), healthOf(120_000)]).toEqual(["green", "amber", "red"]);
    expect([countsAsLive(30_000), countsAsLive(120_000)]).toEqual([true, false]);
  });
  it("validates a heartbeat and observations", () => {
    const cam = "11111111-1111-4111-8111-111111111111";
    expect(heartbeatBody.safeParse({ cameraId: cam, name: "Cam 1", role: "front" }).success).toBe(true);
    expect(heartbeatBody.safeParse({ cameraId: cam, name: "Cam 1", role: "side" }).success).toBe(false);
    const o = { id: cam, cameraId: cam, trackId: 3, capturedAt: 1_800_000_000_000, uncertaintyMs: 80, reads: [{ model: "ppocrv5-mobile", bib: "12", confidence: 0.9, reads: 3 }, { model: "ppocrv6-tiny", bib: "12", confidence: 0.8, reads: 2 }] };
    expect(observationsBody.safeParse({ observations: [o] }).success).toBe(true);
    expect(observationsBody.safeParse({ observations: [{ ...o, capturedAt: -1 }] }).success).toBe(false);
    expect(observationsBody.safeParse({ observations: [] }).success).toBe(false);
  });
});

import { describe, expect, it, vi } from "vitest";
import type { RiderProps } from "@/types/types";
import type { CrossingMessage } from "../../../../plugins/vision/embed/protocol";
import { createRegistrar, outcomeOf, resolveBib } from "../registerCrossing";
import { manualLapBlocked, cameraMayRegister, useVisionMode } from "../mode";

const rider = (bib: number, extra: Partial<RiderProps> = {}) => ({ id: bib, raceUuid: "r", bibNumber: bib, status: "active", raceStatus: "running", lapsCounter: 0, ...extra }) as unknown as RiderProps;
const crossing = (bib: string, id = "c1", atMs = 1_000): CrossingMessage => ({ id, trackId: 1, bib, atMs, uncertaintyMs: 30, estimated: false, confidence: 0.9, camera: { id: "cam", name: "CAM1", role: "front", position: "" }, model: "ppocrv5-mobile" });
const racing = (r: RiderProps) => r.raceStatus === "running";

describe("resolving a camera number to a rider", () => {
  it("finds the one racing rider", () => expect(resolveBib([rider(12)], "r", "12", racing)).toMatchObject({ kind: "rider" }));
  it("unknown number: no rider", () => expect(resolveBib([rider(12)], "r", "99", racing)).toEqual({ kind: "unknown" }));
  it("a partial number never becomes another rider's number", () => expect(resolveBib([rider(122)], "r", "12", racing)).toEqual({ kind: "unknown" }));
  it("listed but finished / not started: not racing", () => expect(resolveBib([rider(12, { raceStatus: "finished" })], "r", "12", racing)).toEqual({ kind: "notRacing" }));
  it("the same number racing in two waves is flagged, never guessed", () => expect(resolveBib([rider(12, { id: 1 }), rider(12, { id: 2 })], "r", "12", racing)).toEqual({ kind: "ambiguous" }));
  it("another race's rider is ignored", () => expect(resolveBib([rider(12, { raceUuid: "other" })], "r", "12", racing)).toEqual({ kind: "unknown" }));
});

describe("registering a crossing", () => {
  const make = (mayRegister = true, ok = true) => {
    const register = vi.fn(() => (ok ? ({ ok: true, actionId: "a", lap: 1, finished: false } as const) : ({ ok: false, reason: "tooSoon" } as const)));
    const r = createRegistrar({ raceUuid: "r", riders: () => [rider(12), rider(7, { raceStatus: "finished" })], isRacing: racing, mayRegister: () => mayRegister, register });
    return { r, register };
  };
  it("registers through the shared mechanism at the camera's capture time", () => {
    const { r, register } = make();
    expect(r(crossing("12", "c1", 5_000))).toBe("registered");
    expect(register).toHaveBeenCalledOnce();
    expect((register.mock.calls[0] as unknown as [RiderProps, Date])[1].getTime()).toBe(5_000);
  });
  it("one crossing id registers at most once, however often it arrives", () => {
    const { r, register } = make();
    expect(r(crossing("12"))).toBe("registered");
    expect(r(crossing("12"))).toBe("duplicate");
    expect(register).toHaveBeenCalledOnce();
  });
  it("a passage the race engine already has (judge or other camera) is a duplicate", () => expect(make(true, false).r(crossing("12"))).toBe("duplicate"));
  it("observe-only modes never register", () => {
    const { r, register } = make(false);
    expect(r(crossing("12"))).toBe("observeOnly");
    expect(register).not.toHaveBeenCalled();
  });
  it("unknown and not-racing numbers register nothing", () => {
    const { r, register } = make();
    expect(r(crossing("99", "a"))).toBe("unknown");
    expect(r(crossing("7", "b"))).toBe("notRacing");
    expect(register).not.toHaveBeenCalled();
  });
  it("maps engine refusals to outcomes", () => {
    expect(outcomeOf({ ok: false, reason: "doubleTap" })).toBe("duplicate");
    expect(outcomeOf({ ok: false, reason: "finished" })).toBe("notRacing");
    expect(outcomeOf({ ok: false, reason: "noPermission" })).toBe("refused");
  });
});

describe("race mode in the app", () => {
  it("blocks manual laps only in CAMERA_ONLY, and lets cameras register in HYBRID and CAMERA_ONLY", () => {
    const set = useVisionMode.getState().set;
    set("x", null);
    expect([manualLapBlocked("x"), cameraMayRegister("x")]).toEqual([false, false]);
    set("x", "HYBRID");
    expect([manualLapBlocked("x"), cameraMayRegister("x")]).toEqual([false, true]);
    set("x", "COMMISSAIRE_ONLY");
    expect([manualLapBlocked("x"), cameraMayRegister("x")]).toEqual([false, false]);
    set("x", "CAMERA_ONLY");
    expect([manualLapBlocked("x"), cameraMayRegister("x")]).toEqual([true, true]);
  });
});

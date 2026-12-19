import { describe, expect, it } from "vitest";
import { raceStateOf } from "../raceState";

const cats = (...s: ("upcoming" | "running" | "finished")[]) => s.map((status) => ({ status }));

describe("the camera follows the race by itself", () => {
  it("before the start: positioning only", () => {
    expect(raceStateOf({ status: "upcoming" }, cats("upcoming", "upcoming"))).toBe("before");
    expect(raceStateOf({}, [])).toBe("before");
    expect(raceStateOf(undefined, [])).toBe("before");
  });
  it("active once a wave has started, including between overlapping or consecutive waves", () => {
    expect(raceStateOf({ status: "running" }, cats("running", "upcoming"))).toBe("active");
    expect(raceStateOf({ status: "running" }, cats("finished", "upcoming"))).toBe("active"); // wave 1 done, wave 2 still to start
    expect(raceStateOf({ status: "running" }, cats("running", "running"))).toBe("active"); // overlapping waves
    expect(raceStateOf({ status: "upcoming" }, cats("running"))).toBe("active"); // race row not updated yet, a category already is
  });
  it("finished when Finish Race was done or every category is over: registration and evidence stop", () => {
    expect(raceStateOf({ status: "finished" }, cats("finished"))).toBe("finished");
    expect(raceStateOf({ status: "running", finalized: true } as never, cats("running"))).toBe("finished");
    expect(raceStateOf({ status: "running" }, cats("finished", "finished"))).toBe("finished");
  });
});

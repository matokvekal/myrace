import { describe, expect, it } from "vitest";
import { raceReadiness, type ReadinessFacts } from "../raceReadiness";

const base: ReadinessFacts = {
  race: { name: "Cup", date: "2026-12-20", time: "08:00" },
  categories: [{ name: "Elite", laps: 3, startTime: "08:00", heat: 1 } as never],
  riders: [{ raceUuid: "r", bibNumber: 1, category: "Elite", subCategory: null, status: "standing" } as never],
  raceUuid: "r", shared: true, judges: 0, published: true, online: true, pending: 0, notApplied: 0,
};
const level = (f: ReadinessFacts, key: string) => raceReadiness(f).find((i) => i.key === key)?.level;

describe("race readiness", () => {
  it("a valid single-judge race has no warnings", () => {
    expect(raceReadiness(base).filter((i) => i.level === "warn")).toEqual([]);
  });
  it("offline is information, never a warning; rejected actions and unpublished warn", () => {
    expect(level({ ...base, online: false, pending: 4 }, "sync")).toBe("info");
    expect(level({ ...base, notApplied: 2 }, "sync")).toBe("warn");
    expect(level({ ...base, published: false }, "public")).toBe("warn");
  });
  it("empty races and missing details warn; a local race skips server checks", () => {
    expect(level({ ...base, riders: [], categories: [] }, "riders")).toBe("warn");
    expect(level({ ...base, race: { name: "", date: "", time: "" } }, "settings")).toBe("warn");
    const local = raceReadiness({ ...base, shared: false });
    expect(local.some((i) => i.key === "sync" || i.key === "public")).toBe(false);
  });
});

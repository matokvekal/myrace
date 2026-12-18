import { describe, expect, it } from "vitest";
import { detectUciAlerts, type DetectCategory, type DetectRider } from "../detection";

/**
 * Detection of riders the commissaire should look at (UCI 80% and lapped rules). Pure and derived from
 * crossings + the clock: alerts only, nothing is ever removed. Times are minutes after the start.
 */
const T0 = Date.UTC(2026, 5, 1, 10, 0, 0);
const MIN = 60_000;
const at = (m: number) => T0 + m * MIN;

/** A rider with crossings at the given minutes (lap 1 starts at 0). */
const rider = (key: number, crossings: number[], over: Partial<DetectRider> = {}): DetectRider => ({
  key,
  lapsCounter: crossings.length,
  lapsDetails: crossings.map((m, i) => ({ startTime: at(i ? crossings[i - 1] : 0), endTime: at(m) })),
  status: "standing",
  raceStatus: "running",
  ...over,
});
const cat = (over: Partial<DetectCategory> = {}): DetectCategory => ({ laps: 6, rule80: true, ruleLapped: true, ...over });

describe("80% rule", () => {
  // The leader's first lap is 10 min: the threshold is 8 min behind the leader at the same lap.
  it("flags a rider at least 80% of the leader's first lap behind at their crossing; not before the threshold", () => {
    const leader = rider(1, [10, 20, 30]);
    const late = rider(2, [18, 36]); // lap 1: +8:00 exactly (boundary) -> flagged
    const ok = rider(3, [17.9, 27.5]); // +7:54 behind at lap 1, +7:30 at lap 2 -> never reaches the threshold
    const alerts = detectUciAlerts(cat({ ruleLapped: false }), [leader, late, ok], at(31));
    expect(alerts.get(2)).toMatchObject({ rule: "pct80", pct80: true });
    expect(alerts.has(3)).toBe(false);
    expect(alerts.has(1)).toBe(false);
  });

  it("boundary: exactly 80% flags, a second less does not", () => {
    const leader = rider(1, [10]);
    expect(detectUciAlerts(cat({ ruleLapped: false }), [leader, rider(2, [18])], at(18)).has(2)).toBe(true);
    expect(detectUciAlerts(cat({ ruleLapped: false }), [leader, rider(2, [17.98])], at(18)).has(2)).toBe(false);
  });

  it("flags a rider who has not crossed yet once the leader's crossing of the lap they are riding is 80% of the first lap old (overdue)", () => {
    const leader = rider(1, [10, 20]);
    const slow = rider(2, [11]); // finished lap 1 at +1, still riding lap 2; leader crossed lap 2 at 20
    expect(detectUciAlerts(cat({ ruleLapped: false }), [leader, slow], at(27)).has(2)).toBe(false); // 7 min since the leader: not yet
    expect(detectUciAlerts(cat({ ruleLapped: false }), [leader, slow], at(28)).get(2)).toMatchObject({ pct80: true }); // 8 min
  });

  it("the alert ends by itself when the rider crosses within the threshold of the leader", () => {
    const leader = rider(1, [10, 20, 30]);
    const slow = rider(2, [11]);
    expect(detectUciAlerts(cat({ ruleLapped: false }), [leader, slow], at(30)).has(2)).toBe(true);
    const crossed = rider(2, [11, 21]);
    expect(detectUciAlerts(cat({ ruleLapped: false }), [leader, crossed], at(30)).has(2)).toBe(false);
  });

  it("final-lap exception: a rider who is on the final lap is never flagged", () => {
    const leader = rider(1, [10, 20, 30, 40, 50]); // 5 of 6 laps done
    const onFinalLap = rider(2, [20, 35, 50, 62, 75]); // 5 laps done, on lap 6 (final), far behind
    const notFinal = rider(3, [20, 40]); // far behind, 2 laps done
    const alerts = detectUciAlerts(cat({ ruleLapped: false }), [leader, onFinalLap, notFinal], at(80));
    expect(alerts.has(2)).toBe(false);
    expect(alerts.has(3)).toBe(true);
  });

  it("does nothing until somebody has completed a lap, and for a one-rider category", () => {
    expect(detectUciAlerts(cat(), [rider(1, []), rider(2, [])], at(60)).size).toBe(0);
    expect(detectUciAlerts(cat(), [rider(1, [10, 20])], at(60)).size).toBe(0);
  });
});

describe("lapped rule", () => {
  it("flags a rider the leader lapped: leader's lap j+1 before the rider's lap j", () => {
    const leader = rider(1, [10, 20, 30]);
    const lapped = rider(2, [25]); // the leader completed lap 2 at 20 and lap 3 at 30, the rider only crossed lap 1 at 25
    const alerts = detectUciAlerts(cat({ rule80: false }), [leader, lapped], at(26));
    expect(alerts.get(2)).toMatchObject({ rule: "lapped", lapped: true, pct80: false });
  });

  it("a difference of ONE lap counter alone is not a lapping (the rider may be just behind)", () => {
    const leader = rider(1, [10, 20]);
    const behind = rider(2, [11]); // one lap fewer, but the leader has not passed the rider
    expect(detectUciAlerts(cat({ rule80: false }), [leader, behind], at(21)).has(2)).toBe(false);
  });

  it("flags while the rider is still on the lap once the leader has completed two more laps (pending)", () => {
    const leader = rider(1, [10, 20, 30]);
    const lagging = rider(2, [12]); // 1 lap done, leader 3 laps done: certainly lapped
    expect(detectUciAlerts(cat({ rule80: false }), [leader, lagging], at(31)).get(2)).toMatchObject({ lapped: true });
  });

  it("never flags the leader, a finished rider, a DNF or an already removed rider", () => {
    const leader = rider(1, [10, 20, 30]);
    const slow = rider(2, [40]);
    const finished = rider(3, [40], { raceStatus: "finished" });
    const dnf = rider(4, [40], { status: "DNF" });
    const removed = rider(5, [40], { removedRule: "lapped" });
    const alerts = detectUciAlerts(cat({ rule80: false }), [leader, slow, finished, dnf, removed], at(41));
    expect([...alerts.keys()]).toEqual([2]);
  });

  it("a removed rider or a DNF never becomes the reference leader", () => {
    const fakeLeader = rider(9, [5, 10, 15, 20], { removedRule: "pct80" }); // would flag everybody if used
    const normal = [rider(1, [10, 20]), rider(2, [11, 22])];
    expect(detectUciAlerts(cat(), [fakeLeader, ...normal], at(23)).size).toBe(0);
  });
});

describe("switches and combinations", () => {
  const field = () => [rider(1, [10, 20, 30]), rider(2, [25])];
  it("a category with both rules off returns nothing", () => {
    expect(detectUciAlerts(cat({ rule80: false, ruleLapped: false }), field(), at(40)).size).toBe(0);
  });
  it("each rule only reports itself", () => {
    expect(detectUciAlerts(cat({ ruleLapped: false }), field(), at(40)).get(2)).toMatchObject({ rule: "pct80", pct80: true, lapped: false });
    expect(detectUciAlerts(cat({ rule80: false }), field(), at(40)).get(2)).toMatchObject({ rule: "lapped", pct80: false, lapped: true });
  });
  it("both rules on and both triggered: lapped wins for the badge, both flags are reported", () => {
    expect(detectUciAlerts(cat(), field(), at(40)).get(2)).toEqual({ rule: "lapped", pct80: true, lapped: true });
  });
  it("is deterministic and independent of the rider order", () => {
    const a = detectUciAlerts(cat(), field(), at(40));
    const b = detectUciAlerts(cat(), field().reverse(), at(40));
    expect([...a.entries()]).toEqual([...b.entries()]);
  });
  it("different categories in one wave are judged separately (each with its own leader and rules)", () => {
    const elite = detectUciAlerts(cat({ rule80: true, ruleLapped: false }), [rider(1, [10, 20]), rider(2, [19, 38])], at(40));
    const masters = detectUciAlerts(cat({ rule80: false, ruleLapped: false }), [rider(11, [14, 28]), rider(12, [30, 60])], at(70));
    expect(elite.has(2)).toBe(true);
    expect(masters.size).toBe(0);
  });
  it("accepts Date, ISO string and number times", () => {
    const r: DetectRider = { key: 5, lapsCounter: 1, lapsDetails: [{ startTime: new Date(at(0)), endTime: new Date(at(18)).toISOString() }], status: "standing", raceStatus: "running" };
    const leader: DetectRider = { key: 1, lapsCounter: 1, lapsDetails: [{ startTime: at(0), endTime: at(10) }], status: "standing", raceStatus: "running" };
    expect(detectUciAlerts(cat({ ruleLapped: false }), [leader, r], at(18)).has(5)).toBe(true);
  });
});

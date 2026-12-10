/**
 * UCI 80% / LAPPED, phase F3: the removal decision, the alert badge on the card, the buttons of the
 * double-tap menu and the alert hook. A category without a rule must look and behave exactly as before.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import RacingRider, { sameCardProps } from "../../../categories/racingRider/RacingRider";
import FinishRider from "../../../categories/finishRider/FinishRider";
import RiderLiveModal from "../RiderLiveModal";
import { useUciAlerts } from "../useUciAlerts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decideRemoval } from "@/utils/uciRemoval";
import { makeCategory, makeRider } from "@/test/factories";
import type { RiderProps } from "@/types/types";

const T0 = new Date("2026-06-01T10:00:00.000Z").getTime();
const MIN = 60_000;
const crossings = (mins: number[]): RiderProps["lapsDetails"] =>
  mins.map((m, i) => ({ lap: i + 1, startTime: new Date(T0 + (i ? mins[i - 1] : 0) * MIN), endTime: new Date(T0 + m * MIN), lapTime: "" }));
const racer = (id: number, mins: number[], over: Partial<RiderProps> = {}) =>
  makeRider({ id, bibNumber: id, category: "Elite", raceStatus: "running", totalLaps: 6, lapsCounter: mins.length, lapsDetails: crossings(mins), timeArrive: mins.length ? new Date(T0 + mins[mins.length - 1] * MIN).toISOString() : null, ...over });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0 + 40 * MIN);
});
afterEach(() => vi.useRealTimers());

describe("decideRemoval", () => {
  const cat = { rule80: true, ruleLapped: false };
  const base = { category: cat, removedInCategory: [] as RiderProps[], maxLocalSeq: 4, shared: false, nowMs: T0 + 30 * MIN };

  it("removes a racing rider under an enabled rule: rule, time, laps, local sequence, policy; leaves the board, never DNF", () => {
    const r = racer(1, [10, 20]);
    const d = decideRemoval({ ...base, rider: r, rule: "pct80" });
    expect(d.ok && d.rider).toMatchObject({ removedRule: "pct80", removedAt: T0 + 30 * MIN, removedLaps: 2, removedSeq: 5, removedPolicy: "commissaire-removal-v1", raceStatus: "finished", status: "standing", lapsCounter: 2 });
  });
  it("on a shared race the sequence is left to the server", () => {
    const d = decideRemoval({ ...base, rider: racer(1, [10]), rule: "pct80", shared: true });
    expect(d.ok && d.rider.removedSeq).toBeNull();
  });
  it("refuses a rule the category did not enable (each rule separately), DNF/DSQ/DNS and a rider no longer racing", () => {
    expect(decideRemoval({ ...base, rider: racer(1, [10]), rule: "lapped" })).toEqual({ ok: false, reason: "rule_off" });
    expect(decideRemoval({ ...base, category: undefined, rider: racer(1, [10]), rule: "pct80" })).toEqual({ ok: false, reason: "rule_off" });
    expect(decideRemoval({ ...base, category: { rule80: false, ruleLapped: true }, rider: racer(1, [10]), rule: "pct80" })).toEqual({ ok: false, reason: "rule_off" });
    expect(decideRemoval({ ...base, rider: racer(1, [10], { status: "DNF" }), rule: "pct80" })).toEqual({ ok: false, reason: "not_racing" });
    expect(decideRemoval({ ...base, rider: racer(1, [10], { raceStatus: "finished" }), rule: "pct80" })).toEqual({ ok: false, reason: "not_racing" });
  });
  it("correcting the rule of a removed rider keeps the time and order", () => {
    const removed = racer(1, [10], { raceStatus: "finished", removedRule: "pct80", removedAt: 111, removedSeq: 3, removedLaps: 1, removedPolicy: "commissaire-removal-v1" });
    const d = decideRemoval({ ...base, category: { rule80: true, ruleLapped: true }, rider: removed, rule: "lapped" });
    expect(d.ok && d.rider).toMatchObject({ removedRule: "lapped", removedAt: 111, removedSeq: 3 });
  });
  it("reinstates: clears every removal field; the rider races on, or is finished if all laps are done; a rider who is not removed is a no-op", () => {
    const removed = racer(1, [10, 20], { raceStatus: "finished", removedRule: "pct80", removedAt: 111, removedSeq: 3, removedLaps: 2, removedPolicy: "commissaire-removal-v1" });
    const d = decideRemoval({ ...base, rider: removed, rule: null });
    expect(d.ok && d.rider).toMatchObject({ removedRule: null, removedAt: null, removedLaps: null, removedSeq: null, removedPolicy: null, raceStatus: "running" });
    const done = decideRemoval({ ...base, rider: { ...removed, lapsCounter: 6 }, rule: null });
    expect(done.ok && done.rider.raceStatus).toBe("finished");
    expect(decideRemoval({ ...base, rider: racer(2, [10]), rule: null })).toEqual({ ok: false, reason: "not_removed" });
  });
  it("a later removal in the category adopts the category's recorded policy", () => {
    const earlier = racer(9, [10], { raceStatus: "finished", removedRule: "pct80", removedAt: 5, removedSeq: 1, removedPolicy: "commissaire-removal-v1" });
    const d = decideRemoval({ ...base, rider: racer(1, [10]), rule: "pct80", removedInCategory: [earlier] });
    expect(d.ok && d.rider.removedPolicy).toBe("commissaire-removal-v1");
  });
});

describe("rider card alert", () => {
  const props = { color: "#f00", onClick: () => {}, onDoubleClick: () => {} };
  it("shows a small 80% / LAPPED badge and a data marker; the card is unchanged without an alert", () => {
    const r = racer(5, [10]);
    const { rerender } = render(<RacingRider rider={r} {...props} />);
    expect(screen.queryByTestId("uci-alert")).toBeNull();
    expect(screen.getByTestId("racing-rider-5").getAttribute("data-uci-alert")).toBeNull();
    expect(screen.getByTestId("racing-rider-5").className).not.toMatch(/uciAlerted/);

    rerender(<RacingRider rider={r} {...props} uciAlert="pct80" />);
    expect(screen.getByTestId("uci-alert").textContent).toBe("80%");
    expect(screen.getByTestId("racing-rider-5").getAttribute("data-uci-alert")).toBe("pct80");
    expect(screen.getByTestId("racing-rider-5").className).toMatch(/uciAlerted/);

    rerender(<RacingRider rider={r} {...props} uciAlert="lapped" />);
    expect(screen.getByTestId("uci-alert").textContent).toBe("LAPPED");

    rerender(<RacingRider rider={r} {...props} uciAlert={null} />);
    expect(screen.queryByTestId("uci-alert")).toBeNull(); // the alert goes away by itself
  });
  it("the memoized card re-renders when the alert changes, and not otherwise", () => {
    const r = racer(5, [10]);
    const base = { rider: r, ...props };
    expect(sameCardProps(base, { ...base })).toBe(true);
    expect(sameCardProps(base, { ...base, uciAlert: "pct80" })).toBe(false);
    expect(sameCardProps({ ...base, uciAlert: "pct80" }, { ...base, uciAlert: "pct80" })).toBe(true);
  });
  it("a single tap still records (one callback), a double tap opens the menu and records nothing", () => {
    const onClick = vi.fn();
    const onDoubleClick = vi.fn();
    render(<RacingRider rider={racer(5, [10])} color="#f00" uciAlert="pct80" onClick={onClick} onDoubleClick={onDoubleClick} />);
    const card = screen.getByTestId("racing-rider-5");
    fireEvent.click(card);
    act(() => { vi.advanceTimersByTime(350); });
    expect(onClick).toHaveBeenCalledTimes(1);
    onClick.mockClear();
    fireEvent.click(card);
    fireEvent.click(card);
    act(() => { vi.advanceTimersByTime(350); });
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });
  it("a removed rider's finished card shows the rule instead of FIN", () => {
    render(<FinishRider rider={racer(7, [10], { raceStatus: "finished", removedRule: "lapped" })} color="#f00" onDoubleClick={() => {}} />);
    expect(screen.getByText("LAPPED")).toBeTruthy();
    expect(screen.queryByText("FIN")).toBeNull();
  });
});

describe("double-tap menu", () => {
  const open = (props: Partial<React.ComponentProps<typeof RiderLiveModal>> = {}) => {
    const onUciRemove = vi.fn();
    render(<RiderLiveModal rider={racer(8, [10])} catColor="#f00" onClose={() => {}} onRevertLap={() => {}} onStatusChange={() => {}} onSaveComment={() => {}} onUciRemove={onUciRemove} {...props} />);
    return onUciRemove;
  };
  it("keeps DSQ, DNS and DNF, and shows no UCI button when the category enabled no rule", () => {
    open({ uciRules: { rule80: false, ruleLapped: false } });
    expect(screen.getByText("DSQ")).toBeTruthy();
    expect(screen.getByText("DNS")).toBeTruthy();
    expect(screen.getByText("DNF")).toBeTruthy();
    expect(screen.queryByTestId("live-uci-row")).toBeNull();
    expect(screen.queryByTestId("uci-remove-80")).toBeNull();
  });
  it("shows only the enabled rule's button; each reports its own rule", () => {
    const onRemove = open({ uciRules: { rule80: true, ruleLapped: false } });
    expect(screen.queryByTestId("uci-remove-lapped")).toBeNull();
    fireEvent.click(screen.getByTestId("uci-remove-80"));
    expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ id: 8 }), "pct80");
  });
  it("both rules: both buttons; the one the detection suggests is marked, the decision stays the commissaire's", () => {
    const onRemove = open({ uciRules: { rule80: true, ruleLapped: true }, uciAlert: "lapped" });
    expect(screen.getByTestId("uci-remove-lapped").getAttribute("data-suggested")).toBe("true");
    expect(screen.getByTestId("uci-remove-80").getAttribute("data-suggested")).toBeNull();
    fireEvent.click(screen.getByTestId("uci-remove-lapped"));
    expect(onRemove).toHaveBeenCalledWith(expect.anything(), "lapped");
  });
  it("a removed rider offers Reinstate (correction), not another removal", () => {
    const removed = racer(8, [10], { raceStatus: "finished", removedRule: "pct80" });
    const onRemove = open({ rider: removed, uciRules: { rule80: true, ruleLapped: true } });
    expect(screen.queryByTestId("uci-remove-80")).toBeNull();
    fireEvent.click(screen.getByTestId("uci-reinstate"));
    expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ id: 8 }), null);
  });
  it("no removal button for a DNF rider, or for a finisher who is not removed", () => {
    open({ rider: racer(8, [10], { status: "DNF", raceStatus: "finished" }), uciRules: { rule80: true, ruleLapped: true } });
    expect(screen.queryByTestId("live-uci-row")).toBeNull();
  });
  it("no removal button for a normal finisher", () => {
    open({ rider: racer(8, [10, 20, 30, 40, 50, 60], { raceStatus: "finished" }), uciRules: { rule80: true, ruleLapped: true } });
    expect(screen.queryByTestId("live-uci-row")).toBeNull();
  });
  it("the menu without UCI props is exactly the old one", () => {
    render(<RiderLiveModal rider={racer(8, [10])} catColor="#f00" onClose={() => {}} onRevertLap={() => {}} onStatusChange={() => {}} onSaveComment={() => {}} />);
    expect(screen.queryByTestId("live-uci-row")).toBeNull();
  });
});

describe("useUciAlerts", () => {
  const leader = () => racer(1, [10, 20, 30]);
  const lagging = () => racer(2, [25]);

  it("returns alerts only for categories that enabled a rule, derived from the crossings", () => {
    const withRules = [makeCategory({ name: "Elite", status: "running", laps: 6, rule80: true, ruleLapped: true })];
    const { result } = renderHook(() => useUciAlerts(withRules, [leader(), lagging()]));
    expect(result.current.get(2)).toMatchObject({ rule: "lapped" });
    expect(result.current.has(1)).toBe(false);
  });
  it("a category with both rules off, or not started: an empty map and no clock", () => {
    const off = [makeCategory({ name: "Elite", status: "running", laps: 6 })];
    const a = renderHook(() => useUciAlerts(off, [leader(), lagging()]));
    expect(a.result.current.size).toBe(0);
    const upcoming = [makeCategory({ name: "Elite", status: "upcoming", laps: 6, rule80: true })];
    expect(renderHook(() => useUciAlerts(upcoming, [leader(), lagging()])).result.current.size).toBe(0);
  });
  it("two categories of one wave are judged with their own rules", () => {
    const cats = [makeCategory({ name: "Elite", status: "running", laps: 6, rule80: true, ruleLapped: true }), makeCategory({ name: "Masters", status: "running", laps: 6 })];
    const masters = [racer(11, [10, 20, 30], { category: "Masters" }), racer(12, [25], { category: "Masters" })];
    const { result } = renderHook(() => useUciAlerts(cats, [leader(), lagging(), ...masters]));
    expect(result.current.has(2)).toBe(true);
    expect(result.current.has(12)).toBe(false); // Masters enabled nothing
  });
  it("the clock-based alert appears by itself as time passes (5 s timer), without any new crossing", () => {
    const cats = [makeCategory({ name: "Elite", status: "running", laps: 6, rule80: true })];
    const lead = racer(1, [10, 20]);
    const slow = racer(2, [11]); // 8 min behind the leader's lap 2 at minute 28
    vi.setSystemTime(T0 + 25 * MIN);
    const { result } = renderHook(() => useUciAlerts(cats, [lead, slow]));
    expect(result.current.has(2)).toBe(false);
    act(() => { vi.setSystemTime(T0 + 29 * MIN); vi.advanceTimersByTime(6_000); });
    expect(result.current.has(2)).toBe(true);
  });

  it("the Live page is NOT asked to re-render by the timer while nothing changed (and the Map stays the same object)", () => {
    const cats = [makeCategory({ name: "Elite", status: "running", laps: 6, rule80: true, ruleLapped: true })];
    const riders = [leader(), lagging()];
    let renders = 0;
    const { result } = renderHook(() => { renders++; return useUciAlerts(cats, riders); });
    const first = result.current;
    const before = renders;
    act(() => { vi.advanceTimersByTime(60_000); }); // twelve timer beats, no new data
    expect(renders).toBe(before);
    expect(result.current).toBe(first);
  });

  it("a category without a rule starts no timer at all", () => {
    const spy = vi.spyOn(globalThis, "setInterval");
    const off = [makeCategory({ name: "Elite", status: "running", laps: 6 })];
    renderHook(() => useUciAlerts(off, [leader(), lagging()]));
    expect(spy).not.toHaveBeenCalled();
  });

  it("honours the race's first-finish-all-finish switch for the final-lap exception, like the card's bell and flag", () => {
    // Elite, 3 laps. The leader has finished all 3, so with first-finish-all-finish every other rider finishes at the
    // next crossing (the group's finish phase): no 80% alert. Switched off, only a rider's OWN final lap exempts.
    const cats = [makeCategory({ name: "Elite", status: "running", laps: 3, rule80: true })];
    const lead = racer(1, [10, 20, 30], { raceStatus: "finished" });
    const slow = racer(2, [25]); // one lap done, 15 minutes behind the leader at lap 1
    vi.setSystemTime(T0 + 45 * MIN);
    const on = renderHook(() => useUciAlerts(cats, [lead, slow], true)).result.current;
    const off = renderHook(() => useUciAlerts(cats, [lead, slow], false)).result.current;
    expect(on.has(2)).toBe(false);
    expect(off.has(2)).toBe(true);
    // undefined = on, as everywhere else in the app
    expect(renderHook(() => useUciAlerts(cats, [lead, slow])).result.current.has(2)).toBe(false);
  });
});

describe("alert styling never replaces the card's own animations", () => {
  it("the alert class sets no `animation` itself (it would silence the tap flash and the ON TRACK pulse); the pulse is on a pseudo-element", () => {
    const css = readFileSync(join(process.cwd(), "src/app/race/[id]/categories/racingRider/racingRider.module.css"), "utf8");
    const rule = (sel: string) => css.slice(css.indexOf(`${sel} {`), css.indexOf("}", css.indexOf(`${sel} {`)));
    expect(rule(".uciAlerted")).not.toMatch(/animation/);
    expect(rule(".uciAlerted::before")).toMatch(/animation: uciAlertPulse [\d.]+s ease-in-out 4;/); // finite: 4 beats
    expect(css).not.toMatch(/animation:[^;]*infinite[^;]*uciAlert|uciAlert[^;]*infinite/);
  });
});

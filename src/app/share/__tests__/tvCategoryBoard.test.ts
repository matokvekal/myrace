import { describe, expect, it } from "vitest";
import { MAX_PANELS, MAX_PANELS_TABLET, maxPanelsFor, panelGrid, panelPages, topPerCategory } from "../broadcast/BroadcastLiveByCategory";
import { countdown, nextPhase, SOON_MS } from "../broadcast/NextWaveCallout";

describe("TV LIVE by category — layout rules", () => {
  it("panel grid by category count: 1 · 2 · 3 · 2×2 · 3×2, never more than 6 at once", () => {
    expect([1, 2, 3, 4, 5, 6].map((n) => panelGrid(n))).toEqual([
      { cols: 1, rows: 1 }, { cols: 2, rows: 1 }, { cols: 3, rows: 1 }, { cols: 2, rows: 2 }, { cols: 3, rows: 2 }, { cols: 3, rows: 2 },
    ]);
    expect(MAX_PANELS).toBe(6);
  });

  it("7+ categories rotate over balanced pages of at most 6", () => {
    const n = (k: number) => panelPages(Array.from({ length: k }, (_, i) => i)).map((p) => p.length);
    expect(n(6)).toEqual([6]);
    expect(n(7)).toEqual([4, 3]);
    expect(n(12)).toEqual([6, 6]);
    expect(n(13)).toEqual([5, 5, 3]);
    expect(n(0)).toEqual([]);
  });

  it("tablet landscape keeps 6 per page (3 × 2); tablet portrait 3 stacked", () => {
    expect(maxPanelsFor(false, false)).toBe(6);
    expect(maxPanelsFor(true, false)).toBe(6);
    expect(maxPanelsFor(true, true)).toBe(3);
  });

  it("tablet portrait: at most 3 categories per page, stacked", () => {
    const n = (k: number) => panelPages(Array.from({ length: k }, (_, i) => i), MAX_PANELS_TABLET).map((p) => p.length);
    expect(n(3)).toEqual([3]);
    expect(n(4)).toEqual([2, 2]);
    expect(n(7)).toEqual([3, 3, 1]);
    expect(panelGrid(3, true)).toEqual({ cols: 1, rows: 3 });
    expect(panelGrid(3)).toEqual({ cols: 3, rows: 1 });
  });

  it("top 10 per category, top 5 once more than 4 categories run", () => {
    expect([1, 4, 5, 6, 7, 12].map(topPerCategory)).toEqual([10, 10, 5, 5, 5, 5]);
  });
});

describe("TV coming up next — what the data supports", () => {
  const start = 1_000_000_000;
  it("starting soon only within 15 min; later = scheduled; past = ready; no time = to be announced", () => {
    expect(nextPhase(start, start - SOON_MS - 1)).toBe("later");
    expect(nextPhase(start, start - SOON_MS)).toBe("soon");
    expect(nextPhase(start, start + 1)).toBe("due");
    expect(nextPhase(null, start)).toBe("tba");
  });
  it("countdown never negative", () => {
    expect(countdown(65_000)).toBe("1:05");
    expect(countdown(3_725_000)).toBe("1:02:05");
    expect(countdown(-5)).toBe("0:00");
  });
});

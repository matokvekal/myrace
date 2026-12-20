// @vitest-environment jsdom
import React, { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { STAGE_MS, StageTransition } from "../modern/StageTransition";
import { hasOverallClassification } from "../model/overall";
import { modernBumper } from "../modern/Bumper";
import { BumperView } from "../../branding/bumpers";
import type { BumperSpec } from "../../branding/types";

describe("stage transitions", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  let mounts: string[] = [];
  function Screen({ name, data }: { name: string; data: number }) {
    useEffect(() => {
      mounts.push(name);
    }, [name]);
    return <p>{`${name}:${data}`}</p>;
  }
  const view = (key: string, scene: string, data = 1, ms = STAGE_MS) => (
    <StageTransition viewKey={key} scene={scene} ms={ms}>
      <Screen name={key} data={data} />
    </StageTransition>
  );

  it("keeps the leaving screen until the new one has arrived, without remounting either", () => {
    mounts = [];
    const r = render(view("live:0", "live"));
    expect(screen.getByTestId("tv-layer").getAttribute("data-kind")).toBeNull();
    r.rerender(view("live:1", "live", 2));
    expect(screen.getByTestId("tv-layer").getAttribute("data-kind")).toBe("page");
    expect(screen.getByTestId("tv-layer-leaving").textContent).toBe("live:0:1");
    expect(screen.getByTestId("tv-layer").textContent).toBe("live:1:2");
    act(() => { vi.advanceTimersByTime(STAGE_MS); });
    expect(screen.queryByTestId("tv-layer-leaving")).toBeNull();
    r.rerender(view("results:0", "results"));
    expect(screen.getByTestId("tv-layer").getAttribute("data-kind")).toBe("scene");
    expect(mounts).toEqual(["live:0", "live:1", "results:0"]);
  });

  it("new data updates the screen on air without starting a transition", () => {
    mounts = [];
    const r = render(view("live:0", "live"));
    r.rerender(view("live:0", "live", 2));
    expect(screen.queryByTestId("tv-layer-leaving")).toBeNull();
    expect(screen.getByTestId("tv-layer").textContent).toBe("live:0:2");
    expect(mounts).toEqual(["live:0"]);
  });

  it("switches at once when transitions are off", () => {
    const r = render(view("live:0", "live", 1, 0));
    r.rerender(view("live:1", "live", 1, 0));
    expect(screen.queryByTestId("tv-layer-leaving")).toBeNull();
    expect(screen.getByTestId("tv-layer").getAttribute("data-kind")).toBeNull();
  });
});

describe("overall classification on Race TV", () => {
  it("is hidden for cross-country, and for MTB when the type names no other format", () => {
    for (const race of [{}, { raceType: "MTB" as const }, { raceType: "MTB" as const, type: "XCO" }, { type: "XC" }, { type: "Cross-Country" }, { raceType: "Gravel" as const, type: "XCC short track" }]) {
      expect(hasOverallClassification(race), JSON.stringify(race)).toBe(false);
    }
  });

  it("is offered for gravel and for formats that have one", () => {
    for (const race of [{ raceType: "Gravel" as const }, { raceType: "MTB" as const, type: "XCM" }, { type: "Marathon" }, { type: "Road" }, { type: "Criterium" }]) {
      expect(hasOverallClassification(race), JSON.stringify(race)).toBe(true);
    }
  });
});

describe("Modern TV logo", () => {
  it("is the Beveled Shields mark in the Modern bumper", () => {
    const spec = modernBumper({ kind: "css", role: "preAd", durationMs: 1000 } as BumperSpec)!;
    render(<BumperView spec={spec} onError={() => undefined} />);
    expect(document.querySelector("img")?.getAttribute("data-logo")).toBe("shields");
    cleanup();
  });
});

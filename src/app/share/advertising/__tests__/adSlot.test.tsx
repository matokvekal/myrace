import { afterEach, describe, expect, it, vi } from "vitest";
import React, { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AdvertisingProvider, AdScope } from "../AdvertisingProvider";
import { AdSlot } from "../AdSlot";
import { AdInterlude, useInterlude } from "../AdInterlude";
import { registerCreativeRenderer } from "../renderers";
import { ADVERTISING_DISABLED, staticSource } from "../source";
import type { AdvertisingConfig, RacePhase } from "../types";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const flush = async () => {
  for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); });
};
const config = (over: Partial<AdvertisingConfig> = {}): AdvertisingConfig => ({
  ...ADVERTISING_DISABLED,
  enabled: true,
  rotationMs: 1_000,
  campaigns: [
    {
      id: "a",
      advertiser: "A",
      scope: { kind: "global" },
      placements: ["MOBILE_TOP", "TV_FULLSCREEN"],
      creatives: [
        { id: "a1", kind: "text", text: "First" },
        { id: "a2", kind: "text", text: "Second" },
      ],
    },
  ],
  ...over,
});

describe("AdSlot", () => {
  it("renders NOTHING (no element, no space) without a provider, with advertising off, or with no campaign", async () => {
    const { container, unmount } = render(<AdSlot placement="MOBILE_TOP" />);
    expect(container.innerHTML).toBe("");
    unmount();
    const off = render(<AdvertisingProvider scope={{}}><AdSlot placement="MOBILE_TOP" /></AdvertisingProvider>);
    await flush();
    expect(off.container.innerHTML).toBe("");
    off.unmount();
    const none = render(<AdvertisingProvider source={staticSource(config())} scope={{}}><AdSlot placement="MOBILE_BOTTOM" /></AdvertisingProvider>);
    await flush();
    expect(none.container.innerHTML).toBe("");
  });

  it("shows and rotates the configured creatives", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });
    render(<AdvertisingProvider source={staticSource(config())} scope={{}}><AdSlot placement="MOBILE_TOP" /></AdvertisingProvider>);
    await flush();
    expect(screen.getByTestId("ad-MOBILE_TOP").textContent).toBe("First");
    act(() => { vi.advanceTimersByTime(1_100); });
    expect(screen.getByTestId("ad-MOBILE_TOP").textContent).toBe("Second");
  });

  it("a broken image is skipped; a throwing renderer renders nothing and the page around it survives", async () => {
    const imgs = config({
      campaigns: [{ id: "i", advertiser: "I", scope: { kind: "global" }, placements: ["MOBILE_TOP"], creatives: [{ id: "bad", kind: "image", src: "/missing.png" }, { id: "ok", kind: "text", text: "Fallback" }] }],
    });
    render(<AdvertisingProvider source={staticSource(imgs)} scope={{}}><AdSlot placement="MOBILE_TOP" /></AdvertisingProvider>);
    await flush();
    fireEvent.error(screen.getByTestId("ad-MOBILE_TOP").querySelector("img")!);
    expect(screen.getByTestId("ad-MOBILE_TOP").textContent).toBe("Fallback");
    cleanup();

    registerCreativeRenderer("text", () => {
      throw new Error("renderer crash");
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const { container } = render(
        <AdvertisingProvider source={staticSource(config())} scope={{}}>
          <p data-testid="race-data">Race data</p>
          <AdSlot placement="MOBILE_TOP" />
        </AdvertisingProvider>,
      );
      await flush();
      expect(screen.getByTestId("race-data")).toBeTruthy();
      expect(container.querySelector("[data-placement]")).toBeNull();
    } finally {
      spy.mockRestore();
      const { registerCreativeRenderer: reg } = await import("../renderers");
      reg("text", ({ creative }) => <span dir="auto">{creative.text}</span>);
    }
  });
});

describe("Race TV commercial break (live sequence)", () => {
  function Tv({ phase, waves = "" }: { phase: RacePhase; waves?: string }) {
    const interlude = useInterlude({ phase, runningWaves: waves, preload: async () => true });
    return (
      <>
        <div data-testid="scene">Live scene</div>
        <AdInterlude {...interlude} />
      </>
    );
  }
  const brk = (over: Partial<AdvertisingConfig["interlude"]> = {}) =>
    config({ interlude: { ...ADVERTISING_DISABLED.interlude, intervalMs: 5_000, adDurationMs: 3_000, maxDurationMs: 30_000, ...over } });

  it("airs bumper → ad → bumper and returns to the broadcast; the scene stays mounted throughout", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false, toFake: ["setTimeout", "setInterval", "Date"] });
    render(<AdvertisingProvider source={staticSource(brk())} scope={{}}><Tv phase="between" /></AdvertisingProvider>);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(screen.queryByTestId("ad-break")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(5_300); });
    expect(screen.getByTestId("bumper-preAd")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(1_600); });
    expect(screen.getByTestId("ad-break").textContent).toMatch(/First/);
    expect(screen.getByTestId("scene")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(3_100); });
    expect(screen.getByTestId("bumper-postAd")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(1_600); });
    expect(screen.queryByTestId("bumper-postAd")).toBeNull();
    expect(screen.queryByTestId("ad-break")).toBeNull();
  });

  it("a wave starting during the ad returns to the race immediately (no post-ad bumper); no break while running", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false, toFake: ["setTimeout", "setInterval", "Date"] });
    function Harness() {
      const [phase, setPhase] = useState<RacePhase>("between");
      return (
        <AdvertisingProvider source={staticSource(brk())} scope={{}}>
          <button onClick={() => setPhase("running")}>go</button>
          <Tv phase={phase} waves={phase === "running" ? "2" : ""} />
        </AdvertisingProvider>
      );
    }
    render(<Harness />);
    // Steps, not one jump: React re-renders between them (preload done → break → ad), as in a browser.
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    await act(async () => { await vi.advanceTimersByTimeAsync(5_300); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1_600); });
    expect(screen.getByTestId("ad-break")).toBeTruthy();
    fireEvent.click(screen.getByText("go"));
    expect(screen.queryByTestId("ad-break")).toBeNull();
    expect(screen.queryByTestId("bumper-postAd")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(screen.queryByTestId("ad-break")).toBeNull();
    expect(screen.queryByTestId("bumper-preAd")).toBeNull();
  });

  it("advertising off: no break ever", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false, toFake: ["setTimeout", "setInterval", "Date"] });
    render(<AdvertisingProvider scope={{}}><AdScope scope={{ phase: "between" }}><Tv phase="between" /></AdScope></AdvertisingProvider>);
    await act(async () => { await vi.advanceTimersByTimeAsync(600_000); });
    expect(screen.queryByTestId("ad-break")).toBeNull();
    expect(screen.queryByTestId("bumper-preAd")).toBeNull();
  });
});

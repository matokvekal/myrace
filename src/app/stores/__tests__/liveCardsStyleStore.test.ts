import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { LIVE_CARDS_STYLE_KEY } from "../liveCardsStyleStore";
import { APPEARANCE_KEY } from "../appearanceStore";

const load = async () => {
  vi.resetModules();
  return await import("../liveCardsStyleStore");
};
const effective = async () => {
  const m = await load();
  return renderHook(() => m.useLiveCardsStyle()).result.current;
};
const appearance = (a: string) => localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ state: { appearance: a }, version: 0 }));

describe("LIVE Cards style preference", () => {
  beforeEach(() => localStorage.clear());

  it("keeps the Original design in the Classic appearance until the judge chooses", async () => {
    expect(await effective()).toBe("original");
  });

  it("is Sunlight in the Modern appearance until the judge chooses", async () => {
    appearance("modern");
    expect(await effective()).toBe("sunlight");
  });

  it("keeps the judge's choice on this device, whatever the appearance", async () => {
    (await load()).useLiveCardsStyleChoice.getState().setStyle("metallic");
    expect(localStorage.getItem(LIVE_CARDS_STYLE_KEY)).toContain("metallic");
    appearance("modern");
    expect(await effective()).toBe("metallic");
  });

  it("accepts the three styles added with TASK-023 and keeps them on this device", async () => {
    for (const style of ["holo", "vegas", "galactic"] as const) {
      (await load()).useLiveCardsStyleChoice.getState().setStyle(style);
      expect(localStorage.getItem(LIVE_CARDS_STYLE_KEY)).toContain(style);
      expect(await effective()).toBe(style);
    }
  });

  it("treats an unknown stored value as not chosen", async () => {
    localStorage.setItem(LIVE_CARDS_STYLE_KEY, JSON.stringify({ state: { style: "neon" }, version: 0 }));
    expect(await effective()).toBe("original");
  });
});

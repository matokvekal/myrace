import { describe, it, expect, beforeEach, vi } from "vitest";
import { LIVE_CARDS_STYLE_KEY } from "../liveCardsStyleStore";

const load = async () => {
  vi.resetModules();
  return (await import("../liveCardsStyleStore")).useLiveCardsStyle;
};

describe("LIVE Cards style preference", () => {
  beforeEach(() => localStorage.clear());

  it("is Sunlight until the judge chooses", async () => {
    expect((await load()).getState().style).toBe("sunlight");
  });

  it("keeps the judge's choice on this device", async () => {
    (await load()).getState().setStyle("metallic");
    expect(localStorage.getItem(LIVE_CARDS_STYLE_KEY)).toContain("metallic");
    expect((await load()).getState().style).toBe("metallic");
  });

  it("falls back to Sunlight for an unknown stored value", async () => {
    localStorage.setItem(LIVE_CARDS_STYLE_KEY, JSON.stringify({ state: { style: "neon" }, version: 0 }));
    expect((await load()).getState().style).toBe("sunlight");
  });
});

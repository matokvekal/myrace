import { describe, it, expect, beforeEach } from "vitest";
import { useBoardStyle, BOARD_STYLE_KEY } from "../boardStyleStore";
import { resolveSettings, DEFAULT_TV_SETTINGS } from "@/share/broadcast/settings";

describe("BOARD style", () => {
  beforeEach(() => { localStorage.clear(); useBoardStyle.setState({ style: "current" }); });
  it("defaults to current and stores a pick", () => {
    expect(useBoardStyle.getState().style).toBe("current");
    useBoardStyle.getState().setStyle("holo");
    expect(JSON.parse(localStorage.getItem(BOARD_STYLE_KEY)!).state.style).toBe("holo");
  });
  it("unknown values fall back to current", () => {
    useBoardStyle.getState().setStyle("nope" as never);
    expect(useBoardStyle.getState().style).toBe("current");
  });
});

describe("Race TV design setting", () => {
  it("is independent of theme, layout and AUTO; link wins; unknown = current", () => {
    expect(DEFAULT_TV_SETTINGS.design).toBe("current");
    expect(resolveSettings({}, { design: "vegas", theme: "night" })).toMatchObject({ design: "vegas", theme: "night" });
    expect(resolveSettings({ design: "galactic" }, { design: "vegas" }).design).toBe("galactic");
    expect(resolveSettings({ design: "zzz" }, {}).design).toBe("current");
  });
});

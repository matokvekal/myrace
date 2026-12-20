import { describe, expect, it } from "vitest";
import { mergeReads, type LocalizedRead } from "../recognition/plateLocalizer";

const read = (text: string, confidence: number, x: number, via = "0/0"): LocalizedRead => ({ text, confidence, box: { x, y: 0.1, w: 0.1, h: 0.05 }, via });

describe("Strategy F merge", () => {
  it("keeps one read per place: a number beats other text, then confidence", () => {
    const kept = mergeReads([read("EPIC", 0.99, 0.5), read("123", 0.7, 0.51, "tilt"), read("123", 0.9, 0.5, "tiles")]);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ text: "123", confidence: 0.9, via: "tiles" });
  });
  it("keeps reads that are in different places", () => {
    expect(mergeReads([read("12", 0.9, 0.1), read("34", 0.9, 0.6)]).map((r) => r.text).sort()).toEqual(["12", "34"]);
  });
});

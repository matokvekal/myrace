import { describe, expect, it } from "vitest";
import type { TFunction } from "i18next";
import { knownLocation, locationLabel } from "../locationLabel";

const t = ((_: string, fallback: string) => fallback) as unknown as TFunction;

describe("locationLabel", () => {
  it("never shows the TBD placeholder", () => {
    for (const blank of ["TBD", "tbd", " ", "", undefined]) expect(locationLabel(blank, t)).toBe("Not specified");
    expect(locationLabel(" Carmel ", t)).toBe("Carmel");
    expect(knownLocation("TBD")).toBe("");
  });
});

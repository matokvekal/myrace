import { describe, expect, it } from "vitest";
import { ENTITLEMENTS, entitlementDefaults, entitlementError } from "../entitlements";

describe("entitlement catalog", () => {
  it("keeps XC on and unreleased modules off and existing features on by default", () => {
    const d = entitlementDefaults();
    for (const k of ["module.relay", "module.camera"]) expect(d[k]).toBe(false);
    expect(d["module.xc"]).toBe(true);
    expect(d.tvConnect).toBe(true);
    expect(d["limit.races"]).toBeNull();
    expect(new Set(ENTITLEMENTS.map((e) => e.key)).size).toBe(ENTITLEMENTS.length);
  });
  it("validates keys, types and ranges", () => {
    expect(entitlementError("nope", true)).toMatch(/Unknown/);
    expect(entitlementError("module.camera", "yes")).toMatch(/true or false/);
    expect(entitlementError("limit.races", 1.5)).toMatch(/whole/);
    expect(entitlementError("limit.races", -1)).toMatch(/between/);
    expect(entitlementError("images.retentionDays", 0)).toMatch(/between/);
    expect(entitlementError("limit.races", null)).toBeNull();
    expect(entitlementError("limit.races", 10)).toBeNull();
  });
});

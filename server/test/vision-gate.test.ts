/** VISION access (Phase 1): default OFF, master switch, entitlement, camera limit. No database needed. */
import { describe, expect, it } from "vitest";
import { ENTITLEMENTS, entitlementDefaults, entitlementError } from "../../src/shared/entitlements";
import { DEFAULT_VISION_MODE, isVisionMode, modeCanRegister } from "../../src/shared/vision/modes";
import { allowanceFrom, cameraSlotAvailable, NO_VISION, requireVision, requireVisionUser, visionForRace, visionForUser } from "../src/vision/gate";

/** A Db whose answers are scripted by the SQL text. */
const fakeDb = (race: { accountId: string | null } | null, stored: Record<string, unknown>) => ({
  one: async () => race,
  query: async () => Object.entries(stored).map(([key, value]) => ({ key, value })),
}) as never;

describe("VISION entitlements", () => {
  it("are off and zero for every customer by default, and enforced", () => {
    const d = entitlementDefaults();
    expect(d["vision.enabled"]).toBe(false);
    expect(d["vision.maxCameras"]).toBe(0);
    expect(ENTITLEMENTS.find((e) => e.key === "vision.enabled")!.enforced).toBe(true);
    expect(ENTITLEMENTS.find((e) => e.key === "vision.maxCameras")!.enforced).toBe(true); // enforced by the camera heartbeat route
  });
  it("validate their values", () => {
    expect(entitlementError("vision.enabled", true)).toBeNull();
    expect(entitlementError("vision.maxCameras", 4)).toBeNull();
    expect(entitlementError("vision.maxCameras", -1)).not.toBeNull();
    expect(entitlementError("vision.maxCameras", 2.5)).not.toBeNull();
    expect(entitlementError("vision.enabled", "yes")).not.toBeNull();
  });
});

describe("VISION gate", () => {
  it("allows only an explicit enable, with a whole positive camera limit", () => {
    expect(allowanceFrom({})).toEqual(NO_VISION);
    expect(allowanceFrom({ "vision.enabled": false, "vision.maxCameras": 5 })).toEqual(NO_VISION);
    expect(allowanceFrom({ "vision.enabled": true, "vision.maxCameras": 3 })).toEqual({ enabled: true, maxCameras: 3 });
    expect(allowanceFrom({ "vision.enabled": true, "vision.maxCameras": null })).toEqual({ enabled: true, maxCameras: 0 });
  });
  it("a race of a customer without the entitlement, or without a customer, has no VISION and answers 404", async () => {
    expect(await visionForRace(fakeDb({ accountId: "a1" }, {}), "r")).toEqual(NO_VISION);
    expect(await visionForRace(fakeDb({ accountId: null }, { "vision.enabled": true }), "r")).toEqual(NO_VISION);
    expect(await visionForRace(fakeDb(null, {}), "r")).toEqual(NO_VISION);
    await expect(requireVision(fakeDb({ accountId: "a1" }, {}), "r")).rejects.toMatchObject({ status: 404 });
  });
  it("is available to a customer an administrator enabled (when the master switch is on)", async () => {
    const env = (await import("../src/config/env")).env as { VISION_ENABLED: boolean };
    env.VISION_ENABLED = true;
    expect(await requireVision(fakeDb({ accountId: "a1" }, { "vision.enabled": true, "vision.maxCameras": 2 }), "r")).toEqual({ enabled: true, maxCameras: 2 });
    env.VISION_ENABLED = false; // master switch off: nobody has it, whatever the customer's value
    expect(await visionForRace(fakeDb({ accountId: "a1" }, { "vision.enabled": true, "vision.maxCameras": 2 }), "r")).toEqual(NO_VISION);
  });
  it("private beta: an enabled customer's ordinary user can never activate VISION; a platform administrator can", async () => {
    const env = (await import("../src/config/env")).env as { VISION_ENABLED: boolean };
    env.VISION_ENABLED = true;
    // `one` answers the race lookup first, then the platform_admins lookup
    const dbFor = (admin: boolean) => {
      let n = 0;
      return { one: async () => (n++ === 0 ? { accountId: "a1" } : admin ? { 1: 1 } : null), query: async () => [{ key: "vision.enabled", value: true }, { key: "vision.maxCameras", value: 2 }] } as never;
    };
    await expect(requireVisionUser(dbFor(false), "r", "u")).rejects.toMatchObject({ status: 404 });
    expect(await visionForUser(dbFor(false), "r", "u")).toEqual(NO_VISION);
    expect(await requireVisionUser(dbFor(true), "r", "u")).toEqual({ enabled: true, maxCameras: 2 });
    env.VISION_ENABLED = false;
  });
  it("limits cameras that are live at once", () => {
    expect(cameraSlotAvailable(0, 0)).toBe(false);
    expect(cameraSlotAvailable(1, 2)).toBe(true);
    expect(cameraSlotAvailable(2, 2)).toBe(false);
  });
});

describe("VISION modes", () => {
  it("default to HYBRID; COMMISSAIRE ONLY is the mode where cameras never register", () => {
    expect(DEFAULT_VISION_MODE).toBe("HYBRID");
    expect(modeCanRegister("COMMISSAIRE_ONLY")).toBe(false);
    expect(modeCanRegister("HYBRID") && modeCanRegister("CAMERA_ONLY")).toBe(true);
    expect(isVisionMode("HYBRID")).toBe(true);
    expect(isVisionMode("camera")).toBe(false);
  });
  it("decide which sources a race accepts", async () => {
    const { policyFor } = await import("../src/vision/policy");
    expect(policyFor("HYBRID")).toMatchObject({ camera: true, manual: true });
    expect(policyFor("COMMISSAIRE_ONLY")).toMatchObject({ camera: false, manual: true });
    expect(policyFor("CAMERA_ONLY")).toMatchObject({ camera: true, manual: false });
  });
});

import { describe, it, expect } from "vitest";
import { recordAcceptance } from "../src/legal/acceptances.js";
import { env } from "../src/config/env.js";
import { TERMS_VERSION } from "../../src/shared/legal/versions.js";

describe("legal acceptance records", () => {
  it("is off by default, so nothing is asked of anyone", () => {
    expect(env.LEGAL_ACCEPTANCE_ENABLED).toBe(false);
  });

  it("stores the server's current version, never one sent by a device", async () => {
    const calls: unknown[][] = [];
    const d = { query: async (_sql: string, params?: unknown[]) => (calls.push(params ?? []), []) };
    await recordAcceptance(d as never, { userId: "u1", document: "terms", context: "renewal", language: "he" });
    expect(calls[0]).toEqual(["u1", "terms", TERMS_VERSION, "renewal", "he", null]);
  });
});

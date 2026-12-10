import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { usesDesignLayer } from "../designRoutes";

describe("Modern design layer", () => {
  it("leaves LIVE, Race TV and Broadcast Studio with their own look", () => {
    expect(usesDesignLayer("/race/abc/heat/1", "")).toBe(false);
    expect(usesDesignLayer("/share/token", "?view=tv&layout=modern")).toBe(false);
    expect(usesDesignLayer("/studio/planner", "")).toBe(false);
    expect(usesDesignLayer("/studio-preview", "")).toBe(false);
  });

  it("covers the other screens", () => {
    for (const p of ["/", "/main", "/race/abc", "/race/abc/board", "/race/abc/results", "/account", "/terms"]) {
      expect(usesDesignLayer(p, "")).toBe(true);
    }
    expect(usesDesignLayer("/share/token", "?tab=results")).toBe(true);
  });

  it("has up-to-date generated rules (run: npm run modern:skin)", () => {
    const script = path.resolve(process.cwd(), "scripts/modern-skin.cjs");
    expect(() => execFileSync(process.execPath, [script, "--check"], { env: { ...process.env, NODE_OPTIONS: "" } })).not.toThrow();
  });
});

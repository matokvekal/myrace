import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ENTITLEMENTS } from "../../../shared/entitlements";

const he = JSON.parse(readFileSync(join(process.cwd(), "public/locales/he/common.json"), "utf8")) as Record<string, string>;
const dir = join(process.cwd(), "src/app/admin");

describe("admin translations", () => {
  it("has a Hebrew string for every admin key used in the screens and every catalog entry", () => {
    const keys = new Set<string>();
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".tsx")))
      for (const m of readFileSync(join(dir, f), "utf8").matchAll(/\bt\("(admin\.[\w.]+)"/g)) keys.add(m[1]);
    for (const e of ENTITLEMENTS) keys.add(`admin.ent.${e.key}`);
    const missing = [...keys].filter((k) => !he[k]);
    expect(missing).toEqual([]);
  });
});

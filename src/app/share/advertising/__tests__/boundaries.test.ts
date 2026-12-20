import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const APP = path.resolve(__dirname, "../../..");
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return d.name === "node_modules" || d.name === "__tests__" ? [] : walk(p);
    return /\.(ts|tsx)$/.test(d.name) ? [p] : [];
  });

describe("advertising boundaries", () => {
  it("no advertising or broadcast branding in the judge interface", () => {
    const judge = [...walk(path.join(APP, "race")), ...walk(path.join(APP, "main"))];
    const offenders = judge.filter((f) => /share\/(advertising|branding)/.test(fs.readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("no network, cookies, storage, scripts or HTML injection in the advertising and branding modules", () => {
    const files = [...walk(path.join(APP, "share/advertising")), ...walk(path.join(APP, "share/branding"))];
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon|document\.cookie|localStorage|sessionStorage|<script|dangerouslySetInnerHTML|\beval\(/);
    }
  });

  it("the development demo is reachable only behind import.meta.env.DEV", () => {
    const importers = walk(APP).filter((f) => !f.endsWith("devDemo.ts") && /["']\.\/devDemo["']|advertising\/devDemo/.test(fs.readFileSync(f, "utf8")));
    expect(importers.map((f) => path.basename(f))).toEqual(["source.ts"]);
    expect(fs.readFileSync(path.join(APP, "share/advertising/source.ts"), "utf8")).toMatch(/import\.meta\.env\.DEV && [^\n]*\n\s*return \{ id: "dev-demo", load: \(\) => import\("\.\/devDemo"\)/);
  });
});

import { defineConfig } from "vitest/config";

delete process.env.VSCODE_INSPECTOR_OPTIONS;
if (process.env.NODE_OPTIONS?.includes("js-debug")) delete process.env.NODE_OPTIONS;

// Pure logic only. Not part of the core test run (root vitest includes src/** only).
export default defineConfig({
  root: __dirname,
  test: { include: ["tests/**/*.test.ts"], environment: "node", minWorkers: 1, maxWorkers: 1 },
});

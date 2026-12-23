import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

// Editors can attach a debugger to every Node child process (VS Code "auto attach"): drop it for test runs.
delete process.env.VSCODE_INSPECTOR_OPTIONS;
if (process.env.NODE_OPTIONS?.includes("js-debug")) delete process.env.NODE_OPTIONS;

// Fast unit + integration tests (jsdom). Browser E2E stays in Playwright (tests/).
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(__dirname, "src/app") } },
  test: {
    environment: "jsdom",
    // Low memory on development machines: two workers at most. CI runners keep the default.
    ...(process.env.CI ? {} : { minWorkers: 1, maxWorkers: 2 }),
    globals: true,
    setupFiles: ["./src/app/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}", "plugins/vision-collect/tests/**/*.test.{ts,tsx}"],
    css: { include: [/.+/], modules: { classNameStrategy: "non-scoped" } },
    restoreMocks: true,
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "json-summary", "html", "lcov"],
      include: [
        "src/app/utils/**",
        "src/shared/**",
        "src/app/stores/**",
        "src/app/services/riderRowMapper.ts",
        "src/app/race/[[]id]/raceMode/**",
        "src/app/race/[[]id]/schedule/Schedule.tsx",
        "src/app/race/[[]id]/heat/**/useLapRecording.ts",
      ],
      exclude: ["**/*.test.*", "**/*.module.css"],
    },
  },
});

/** Starts the harness over plain http on localhost for the browser checks. VISION_PORT overrides 5180. */
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export async function startHarness() {
  const port = process.env.VISION_PORT || "5180";
  const url = `http://localhost:${port}/`;
  if (await fetch(url).then(() => true, () => false)) throw new Error(`port ${port} is in use: set VISION_PORT`);
  const vite = spawn(process.execPath, [resolve(root, "../../node_modules/vite/bin/vite.js"), "-c", join(root, "harness/vite.config.ts")], {
    cwd: root,
    env: { ...process.env, VISION_HTTP: "1", VISION_PORT: port, NODE_OPTIONS: "" },
    stdio: "ignore",
  });
  for (let i = 0; ; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return { url, stop: () => vite.kill() };
    if (i > 100 || vite.exitCode !== null) {
      vite.kill();
      throw new Error("harness server did not start");
    }
    await new Promise((r) => setTimeout(r, 200));
  }
}

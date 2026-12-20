// Builds the VISION camera page into dist/vision-camera (code and Web Workers only). The ONNX Runtime WASM files are removed
// again: they ship in the separate vision-assets archive and are served behind a ticket (server/src/vision/assets.ts).
// Skipped when plugins/vision does not exist (the plugin is removable).
import { existsSync, readdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const config = path.join(root, "plugins/vision/harness/vite.build.config.ts");
if (!existsSync(config)) { console.log("plugins/vision not present: no camera page built"); process.exit(0); }
// Its own dependency (npm ci --prefix plugins/vision). A release build sets VISION_CAMERA_REQUIRED=1 and fails without it; other builds skip.
if (!existsSync(path.join(root, "plugins/vision/node_modules/onnxruntime-web"))) {
  if (process.env.VISION_CAMERA_REQUIRED === "1") { console.error("plugins/vision dependencies are not installed (npm ci --prefix plugins/vision)"); process.exit(1); }
  console.log("plugins/vision dependencies not installed: camera page not built"); process.exit(0);
}
execFileSync(process.execPath, [path.join(root, "node_modules/vite/bin/vite.js"), "build", "-c", config], { stdio: "inherit", cwd: root });
const assets = path.join(root, "dist/vision-camera/assets");
for (const f of readdirSync(assets)) if (f.endsWith(".wasm")) rmSync(path.join(assets, f));
console.log("camera page built; WASM left out (vision-assets archive)");

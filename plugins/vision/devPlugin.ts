/**
 * Development/LAN-trial wiring of the VISION camera page into the app's Vite server. Loaded by vite.config.ts only when this folder exists
 * (removing plugins/vision removes the whole feature), and only for `vite` (serve), never for `vite build`:
 *   /vision-camera.html   the camera page (harness/index.html in embed mode) shown inside the CAMERA modal
 *   /vision-assets/*      the recognition models and ONNX runtime files, read from plugins/vision/assets (never copied to public/)
 * Shipping the camera page and the models to production is a separate, explicitly approved step (docs/BETA-PLAN.md).
 */
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

const TYPES: Record<string, string> = { ".wasm": "application/wasm", ".mjs": "text/javascript", ".js": "text/javascript", ".json": "application/json", ".onnx": "application/octet-stream", ".txt": "text/plain" };

export function visionDev(): Plugin {
  const root = __dirname;
  const assets = path.join(root, "assets");
  return {
    name: "commissaire-vision-dev",
    apply: "serve",
    config: () => ({ optimizeDeps: { exclude: ["onnxruntime-web"] }, worker: { format: "es" as const } }),
    configureServer(server) {
      // VISION_ISOLATE=1 (set by the beta stack): cross-origin isolation, so the recognition engine can use WASM threads. The app
      // then loads only what allows it ("credentialless" lets third-party images through). Off by default: nothing else changes.
      if (process.env.VISION_ISOLATE === "1") {
        server.middlewares.use((_req, res, next) => {
          res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
          res.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
          next();
        });
      }
      server.middlewares.use(async (req, res, next) => {
        const url = decodeURIComponent((req.url ?? "").split("?")[0]!);
        if (url === "/vision-camera.html") {
          const html = readFileSync(path.join(root, "harness/index.html"), "utf8").replace('src="./main.ts"', 'src="/plugins/vision/harness/main.ts"');
          res.setHeader("content-type", "text/html; charset=utf-8");
          res.setHeader("cache-control", "no-store");
          res.end(await server.transformIndexHtml(url, html));
          return;
        }
        if (url.startsWith("/vision-assets/")) {
          const file = path.normalize(path.join(assets, url.slice("/vision-assets/".length)));
          if (!file.startsWith(assets + path.sep) || !existsSync(file) || !statSync(file).isFile()) { res.statusCode = 404; res.end("Not found"); return; }
          res.setHeader("content-type", TYPES[path.extname(file)] ?? "application/octet-stream");
          res.setHeader("content-length", String(statSync(file).size));
          res.setHeader("cache-control", "public, max-age=3600");
          createReadStream(file).pipe(res);
          return;
        }
        next();
      });
    },
  };
}

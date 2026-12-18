import path from "node:path";
import { defineConfig } from "vite";

/**
 * Production build of the CAMERA page (VISION private beta): code only.
 *
 *   npx vite build -c plugins/vision/harness/vite.build.config.ts   (from the repository root)
 *
 * Output: dist/vision-camera/  (vision-camera.html + its scripts and Web Workers).
 * The models and ONNX Runtime WASM files are NOT in this build and not in Git: they are a separate release asset
 * (see plugins/vision/docs/PRODUCTION.md) served from /vision-assets/. Regular pages never import any of this.
 */
const plugin = path.resolve(__dirname, "..");
const repo = path.resolve(plugin, "../..");

export default defineConfig({
  root: __dirname,
  base: "/vision-camera/",
  appType: "mpa",
  worker: { format: "es" },
  optimizeDeps: { exclude: ["onnxruntime-web"] },
  build: {
    outDir: path.join(repo, "dist/vision-camera"),
    emptyOutDir: true,
    copyPublicDir: false,
    sourcemap: false,
    rollupOptions: { input: { "vision-camera": path.join(__dirname, "index.html") } },
  },
});

import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";

const plugin = path.resolve(__dirname, "..");
const key = path.join(plugin, ".cert/key.pem");
// VISION_HTTP=1: plain http for automated checks on localhost (already a secure context there).
const https = !process.env.VISION_HTTP && existsSync(key) ? { key: readFileSync(key), cert: readFileSync(path.join(plugin, ".cert/cert.pem")) } : undefined;
// Cross-origin isolation: lets ONNX Runtime use WASM threads.
const headers = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };

// The server listens on the LAN for the phone: serve this plugin and what it imports, not the repository.
const repo = path.resolve(plugin, "../..");
// A worktree may link node_modules to the main checkout: Vite serves the files under their real path.
const modules = path.join(repo, "node_modules");
const allow = [plugin, modules, realpathSync(modules)];

export default defineConfig({
  root: __dirname,
  // No single-page fallback: a missing model must be a 404, not this page.
  appType: "mpa",
  publicDir: path.join(plugin, "assets"),
  server: { host: "0.0.0.0", port: Number(process.env.VISION_PORT) || 5180, strictPort: true, https, headers, fs: { allow, deny: ["**/footage/**", "**/datasets/**", "**/reports/**", "**/.env*", "**/*.pem", "**/*.crt", "**/.git/**"] } },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["onnxruntime-web"] },
  build: { outDir: path.join(plugin, "reports/harness-build"), emptyOutDir: true, copyPublicDir: false },
});

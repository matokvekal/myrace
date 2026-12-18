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
      // VISION_QUICK_LOGIN_FILE (set by the beta stack only): /vision-login signs this phone in as the stack's throwaway owner and opens
      // the test race, so a field test needs no typing. The login is made here, on the PC, from the stack's own file; nothing of it is in
      // the app. Anyone who can reach this dev server on the Wi-Fi can use it: it exists only for the local throwaway database.
      const quickFile = process.env.VISION_QUICK_LOGIN_FILE, quickApi = process.env.VISION_QUICK_API;
      if (quickFile && quickApi) {
        server.middlewares.use(async (req, res, next) => {
          if ((req.url ?? "").split("?")[0] !== "/vision-login") return next();
          try {
            const txt = readFileSync(quickFile, "utf8");
            const email = /^email: (.*)$/m.exec(txt)![1]!.trim(), password = /^password: (.*)$/m.exec(txt)![1]!.trim();
            const post = async (p: string, body: unknown, token?: string) => (await fetch(quickApi + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json() as Promise<any>;
            const auth = await post("/auth/login", { email, password, deviceId: "vision-quick-login" });
            const races = await post("/races", undefined, auth.accessToken);
            void races; const target = "/main";
            const session = JSON.stringify({ accessToken: auth.accessToken, refreshToken: auth.refreshToken, user: auth.user });
            res.setHeader("content-type", "text/html; charset=utf-8");
            res.setHeader("cache-control", "no-store");
            res.end(`<!doctype html><meta charset=utf-8><title>VISION sign-in</title><p>Signing in…</p><script>try{localStorage.setItem("commissaire.live.session",${JSON.stringify(session)});localStorage.setItem("commissaire.live.lastUserId",${JSON.stringify(String(auth.user.id))});}catch(e){document.body.textContent="Could not save the sign-in: "+e}location.replace(${JSON.stringify(target)});</script>`);
          } catch (e) {
            res.statusCode = 500;
            res.end("Quick sign-in failed: " + (e as Error).message);
          }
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

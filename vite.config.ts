import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { existsSync, readFileSync } from 'node:fs'

export default defineConfig(async ({ mode, command }) => {
  // VISION (private beta, removable): its dev wiring exists only while plugins/vision does, and only for the dev server.
  const visionPlugin = command === 'serve' && existsSync(path.resolve(__dirname, 'plugins/vision/devPlugin.ts')) ? (await import('./plugins/vision/devPlugin')).visionDev() : null;
  // Phones need https for the camera: VISION_HTTPS=1 serves the dev server with the plugin's local certificate (plugins/vision/.cert).
  const visionKey = path.resolve(__dirname, 'plugins/vision/.cert/key.pem');
  const visionHttps = process.env.VISION_HTTPS === '1' && existsSync(visionKey) ? { key: readFileSync(visionKey), cert: readFileSync(path.resolve(__dirname, 'plugins/vision/.cert/cert.pem')) } : undefined;

  const deploymentEnv = process.env.VITE_DEPLOYMENT_ENV ?? (mode === "production" ? "production" : "development");
  if (!["development", "test", "production"].includes(deploymentEnv)) {
    throw new Error(`Unsupported VITE_DEPLOYMENT_ENV: ${deploymentEnv}`);
  }

  // Local development only: forward the app's same-origin /api and /socket.io to a cloud server, whose CORS list
  // admits only its own site. Set DEV_API_PROXY together with VITE_SERVER_URL=/ (docs/dev-cloud-api.md).
  // Not VITE_-prefixed, so it never reaches the bundle; `vite build` has no dev server.
  const apiProxy = process.env.DEV_API_PROXY ?? loadEnv(mode, process.cwd(), 'DEV_').DEV_API_PROXY;

  return {
    plugins: [
      react(),
      ...(visionPlugin ? [visionPlugin] : []),
      {
        name: "commissaire-deployment-marker",
        transformIndexHtml(html: string) {
          return html.replace(
            'name="commissaire-environment" content="development"',
            `name="commissaire-environment" content="${deploymentEnv}"`,
          );
        },
      },
    ],
    base: '/',
    build: {
      // The Pages artifact is public — never ship source maps (they embed the
      // full original TypeScript). `npm run build` additionally runs
      // scripts/verify-dist.mjs to strip anything else that leaked via public/.
      sourcemap: false,
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src/app'),
      },
    },
    // No `define` for VITE_APP_VERSION: src/app/version.json is the version shown
    // in the app. (A define from package.json's "0.1.2" used to override it.) A real
    // VITE_APP_VERSION env var at build time still wins, through Vite's own env.
    server: {
      host: '0.0.0.0',
      port: Number(process.env.VISION_APP_PORT) || 3000,
      ...(visionHttps ? { https: visionHttps } : {}),
      ...(apiProxy
        ? {
            proxy: {
              '/api': { target: apiProxy, changeOrigin: true },
              '/socket.io': { target: apiProxy, changeOrigin: true, ws: true },
            },
          }
        : {}),
    },
  };
});

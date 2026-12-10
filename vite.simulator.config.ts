/**
 * The Training Simulator's own build, run after the app's (npm run build). Separate on purpose: the
 * app's bundle is exactly what it was without it, and the simulator is compiled with NO server,
 * cloud or analytics settings (no VITE_* variable reaches it). In development the normal dev server
 * serves simulator.html, and the frame's own isolation does the blocking.
 */
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

/** Parts of the shared screens that training never needs: not worth keeping for offline use. */
const NOT_KEPT_OFFLINE = /(xlsx|QrScanner|ImageCapture|tesseract|Map-|raceExport|raceImport)/i;

/** simulator-files.json: what the app asks for once, so the simulator opens with no signal. */
function offlineFileList(): Plugin {
  return {
    name: "commissaire-simulator-files",
    enforce: "post",
    generateBundle(_options, bundle) {
      const files = ["simulator.html", "simulator-app.html"].concat(
        Object.keys(bundle).filter((f) => /\.(js|css)$/.test(f) && !NOT_KEPT_OFFLINE.test(f))
      );
      this.emitFile({ type: "asset", fileName: "simulator-files.json", source: JSON.stringify([...new Set(files)]) });
    },
  };
}

export default defineConfig({
  base: "/",
  envPrefix: "SIMULATOR_PUBLIC_",
  publicDir: false,
  plugins: [react(), offlineFileList()],
  resolve: { alias: { "@": path.resolve(__dirname, "src/app") } },
  build: {
    sourcemap: false,
    emptyOutDir: false,
    assetsDir: "simulator-assets",
    rollupOptions: {
      input: {
        simulator: path.resolve(__dirname, "simulator.html"),
        simulatorApp: path.resolve(__dirname, "simulator-app.html"),
      },
    },
  },
});

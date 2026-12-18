#!/usr/bin/env node
/**
 * Packs the VISION model files into a versioned release archive (never committed to Git, never in the web release).
 *
 *   node plugins/vision/tools/pack-vision-assets.mjs <output dir>
 *
 * Reads plugins/vision/assets (made by `npm run assets` in plugins/vision), takes ONLY the allow-listed files below,
 * writes manifest.json (version = hash of the file hashes, compat = server/src/vision/assets.ts VISION_ASSETS_COMPAT, SHA-256 per file,
 * licence per model), then vision-assets-<version>.tar.gz and SHA256SUMS. The Linux agent unpacks it into VISION_ASSETS_DIR and the
 * API serves it only to a platform administrator. If the version and checksums of an installed copy match, nothing is copied again.
 */
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createReadStream } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const plugin = path.resolve(here, "..");
const repo = path.resolve(plugin, "../..");
const src = path.join(plugin, "assets");
const out = path.resolve(process.argv[2] ?? "");
if (!process.argv[2]) { console.error("usage: pack-vision-assets.mjs <output dir>"); process.exit(1); }

// Licence register: docs/PLATE-DETECTOR-PLAN.md section 5 (checked 2026-12-17; code licences re-read from GitHub 2026-12-18).
const LICENCES = [
  { name: "PP-OCRv5 / PP-OCRv6 (PaddleOCR)", licence: "Apache-2.0", source: "https://github.com/PaddlePaddle/PaddleOCR", files: ["models/PP-OCRv5_mobile_det", "models/en_PP-OCRv5_mobile_rec", "models/PP-OCRv6_tiny_det", "models/PP-OCRv6_tiny_rec"] },
  { name: "YOLOX (Megvii)", licence: "Apache-2.0", source: "https://github.com/Megvii-BaseDetection/YOLOX", files: ["models/yolox-nano", "models/yolox-tiny"] },
  { name: "ONNX Runtime Web (Microsoft)", licence: "MIT", source: "https://github.com/microsoft/onnxruntime", files: ["ort"] },
];
// NOT packed on purpose: digits-crnn (trained on Windows system fonts: licence not cleared) and every .pt checkpoint.
const FILES = [
  "models/PP-OCRv5_mobile_det/inference.onnx",
  "models/en_PP-OCRv5_mobile_rec/inference.onnx", "models/en_PP-OCRv5_mobile_rec/dict.json",
  "models/PP-OCRv6_tiny_det/inference.onnx",
  "models/PP-OCRv6_tiny_rec/inference.onnx", "models/PP-OCRv6_tiny_rec/dict.json",
  "models/yolox-nano/inference.onnx", "models/yolox-tiny/inference.onnx",
  ...["", ".asyncify", ".jsep"].flatMap((v) => [`ort/ort-wasm-simd-threaded${v}.mjs`, `ort/ort-wasm-simd-threaded${v}.wasm`]),
];

const sha = (file) => new Promise((res, rej) => { const h = createHash("sha256"); createReadStream(file).on("data", (d) => h.update(d)).on("end", () => res(h.digest("hex"))).on("error", rej); });
const compat = Number(/VISION_ASSETS_COMPAT\s*=\s*(\d+)/.exec(readFileSync(path.join(repo, "server/src/vision/assets.ts"), "utf8"))?.[1]);
if (!compat) throw new Error("VISION_ASSETS_COMPAT not found in server/src/vision/assets.ts");

const files = {};
for (const f of FILES) {
  const p = path.join(src, f);
  if (!existsSync(p) || !statSync(p).isFile()) throw new Error(`missing ${f}: run "npm run assets" in plugins/vision`);
  files[f] = await sha(p);
}
const version = createHash("sha256").update(JSON.stringify(files)).digest("hex").slice(0, 12);
const manifest = { version, compat, builtAt: new Date().toISOString(), files, licences: LICENCES };

const stage = path.join(out, `stage-${version}`);
rmSync(stage, { recursive: true, force: true });
for (const f of FILES) { mkdirSync(path.dirname(path.join(stage, "vision-assets", f)), { recursive: true }); cpSync(path.join(src, f), path.join(stage, "vision-assets", f)); }
writeFileSync(path.join(stage, "vision-assets", "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
const archive = `vision-assets-${version}.tar.gz`;
mkdirSync(out, { recursive: true });
execFileSync("tar", ["-C", stage, "-czf", path.join(out, archive), "vision-assets"]);
rmSync(stage, { recursive: true, force: true });
const digest = await sha(path.join(out, archive));
writeFileSync(path.join(out, "vision-assets.SHA256SUMS"), `${digest}  ${archive}\n`);
console.log(`VISION_ASSETS_VERSION=${version}\nVISION_ASSETS_FILE=${archive}\nSHA256=${digest}\nfiles=${FILES.length} compat=${compat}`);

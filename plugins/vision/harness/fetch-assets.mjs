#!/usr/bin/env node
// Downloads the OCR models once (checksum-verified) and copies the ONNX Runtime wasm files into assets/
// (git-ignored), and makes a self-signed certificate so a phone on the LAN may open the camera.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readdir, writeFile, access } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const assets = join(root, "assets");
const exists = (p) => access(p).then(() => true, () => false);
const { base, models } = JSON.parse(readFileSync(join(root, "recognition/models.json"), "utf8"));

/** Files of an uncompressed ustar archive. */
function* untar(buf) {
  for (let at = 0; at + 512 <= buf.length; ) {
    const name = buf.toString("utf8", at, at + 100).replace(/\0.*$/, "");
    if (!name) return;
    const size = parseInt(buf.toString("ascii", at + 124, at + 136).replace(/\0.*$/, "").trim(), 8) || 0;
    yield { name, data: buf.subarray(at + 512, at + 512 + size) };
    at += 512 + Math.ceil(size / 512) * 512;
  }
}

/** The character_dict list of the recognizer's inference.yml. */
function dictionary(yml) {
  const lines = yml.slice(yml.indexOf("character_dict:")).split("\n").slice(1);
  const out = [];
  for (const line of lines) {
    const m = /^\s*- (.*?)\r?$/.exec(line);
    if (!m) break;
    let v = m[1];
    if (v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1).replace(/''/g, "'");
    else if (v.startsWith('"')) v = JSON.parse(v);
    out.push(v);
  }
  return out;
}

for (const [name, sha256] of Object.entries(models)) {
  const dir = join(assets, "models", name);
  if (await exists(join(dir, "inference.onnx"))) continue;
  console.log(`downloading ${name}`);
  const res = await fetch(`${base}${name}_onnx_infer.tar`);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const tar = Buffer.from(await res.arrayBuffer());
  const got = createHash("sha256").update(tar).digest("hex");
  if (got !== sha256) throw new Error(`${name}: checksum mismatch (${got})`);
  const files = new Map();
  for (const f of untar(tar)) {
    const base = f.name.split("/").pop();
    if (!files.has(base)) files.set(base, f.data);
  }
  await mkdir(dir, { recursive: true });
  if (name.endsWith("_rec")) await writeFile(join(dir, "dict.json"), JSON.stringify(dictionary(files.get("inference.yml").toString("utf8"))));
  await writeFile(join(dir, "inference.onnx"), files.get("inference.onnx"));
}

const dist = join(root, "node_modules/onnxruntime-web/dist");
await mkdir(join(assets, "ort"), { recursive: true });
for (const f of await readdir(dist)) if (/^ort-wasm.*\.(wasm|mjs)$/.test(f)) await copyFile(join(dist, f), join(assets, "ort", f));

const cert = join(root, ".cert");
if (!(await exists(join(cert, "cert.pem")))) {
  const lan = Object.values(networkInterfaces()).flat().filter((n) => n?.family === "IPv4" && !n.internal).map((n) => `IP:${n.address}`);
  const hosts = ["DNS:localhost", "IP:127.0.0.1", ...lan];
  await mkdir(cert, { recursive: true });
  const tried = ["openssl", "C:/Program Files/Git/mingw64/bin/openssl.exe", "C:/Program Files/Git/usr/bin/openssl.exe"];
  const ok = tried.some((bin) => {
    try {
      execFileSync(bin, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30", "-subj", "/CN=vision-harness", "-addext", `subjectAltName=${hosts.join(",")}`, "-keyout", join(cert, "key.pem"), "-out", join(cert, "cert.pem")], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  });
  console.log(ok ? `certificate made for ${hosts.join(", ")}` : "openssl not found: the harness will be http (camera works on localhost only)");
}
console.log("assets ready");

// 把 @imgly/background-removal-data 內「實際會用到」的資源複製到 public/bgremoval，
// 讓 App 在執行時只向自己的網域取模型，不需連到 IMG.LY 的 CDN。
// 只保留 small 模型（約 44 MB）與四種 onnxruntime wasm 變體（不含 WebGPU/training 版）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = path.join(root, "node_modules/@imgly/background-removal-data/dist");
const dstDir = path.join(root, "public/bgremoval");

const KEEP = [
  "/models/small",
  "/onnxruntime-web/ort-wasm.wasm",
  "/onnxruntime-web/ort-wasm-threaded.wasm",
  "/onnxruntime-web/ort-wasm-simd.wasm",
  "/onnxruntime-web/ort-wasm-simd-threaded.wasm",
];

if (!fs.existsSync(path.join(srcDir, "resources.json"))) {
  console.error("找不到 @imgly/background-removal-data，請先執行 npm install");
  process.exit(1);
}

const all = JSON.parse(fs.readFileSync(path.join(srcDir, "resources.json"), "utf8"));
const trimmed = {};
const hashes = new Set();
for (const key of KEEP) {
  if (!all[key]) {
    console.error(`resources.json 缺少 ${key}`);
    process.exit(1);
  }
  trimmed[key] = all[key];
  for (const c of all[key].chunks) hashes.add(c.hash);
}

fs.mkdirSync(dstDir, { recursive: true });
let copied = 0;
for (const h of hashes) {
  const to = path.join(dstDir, h);
  if (!fs.existsSync(to)) {
    fs.copyFileSync(path.join(srcDir, h), to);
    copied++;
  }
}
fs.writeFileSync(path.join(dstDir, "resources.json"), JSON.stringify(trimmed));
console.log(`[bgremoval] ${hashes.size} 個資源檔就緒（本次新複製 ${copied} 個）→ public/bgremoval`);

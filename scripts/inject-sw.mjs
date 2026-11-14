// 建置後處理：把「App 外殼檔案清單」與版本雜湊寫進 dist/sw.js。
// 為什麼需要：Vite 輸出的 JS/CSS 檔名帶雜湊，Service Worker 第一次安裝時
// 頁面早已載入完這些檔案（當下尚未被 SW 控制），所以必須在 install 時主動預先快取，
// 否則離線重新整理會得到白畫面（E2E 曾實際重現此問題）。
// 去背模型與 wasm（約 80 MB）不預先快取，改為「第一次使用時」才快取。
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
const swPath = path.join(dist, "sw.js");
if (!fs.existsSync(swPath)) throw new Error("dist/sw.js 不存在，請先執行 vite build");

const files = [];
(function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    const rel = path.relative(dist, abs).split(path.sep).join("/");
    if (ent.isDirectory()) {
      if (rel === "bgremoval") continue; // 大型模型：執行時才快取
      walk(abs);
    } else if (rel !== "sw.js" && !rel.endsWith(".map")) {
      files.push(rel);
    }
  }
})(dist);
files.sort();

const hash = createHash("sha256");
for (const f of files) hash.update(f).update(String(fs.statSync(path.join(dist, f)).size)).update(fs.readFileSync(path.join(dist, f)));
const version = `food-dex-${hash.digest("hex").slice(0, 10)}`;

const precache = ["./", ...files.map((f) => `./${f}`)];
let src = fs.readFileSync(swPath, "utf8");
if (!src.includes("/*__PRECACHE__*/") || !src.includes("/*__VERSION__*/")) {
  throw new Error("sw.js 缺少 __PRECACHE__ / __VERSION__ 佔位符");
}
src = src.replace(/\/\*__PRECACHE__\*\/\s*\[\s*\]/, JSON.stringify(precache)).replace(/\/\*__VERSION__\*\/\s*"[^"]*"/, JSON.stringify(version));
fs.writeFileSync(swPath, src);
console.log(`inject-sw: ${version}，預先快取 ${precache.length} 個檔案（不含 bgremoval/）`);

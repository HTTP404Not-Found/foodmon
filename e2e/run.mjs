// 端對端測試：在真實 Chrome（headless、手機尺寸）上跑完整流程。
// 用法：node e2e/run.mjs [core|denied|poor|failure|rewards|album|layout|social|monthly|all]   （預設 all）
// 需先 npm run build；若 4173 沒有伺服器，會自動啟動 vite preview。
import { chromium } from "playwright-core";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TMP = path.join(ROOT, "e2e/.tmp");
const ART = path.join(ROOT, "e2e/artifacts");
const BASE = "http://localhost:4173/";
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const MODEL_TIMEOUT = 240_000;
const GEO = { latitude: 25.033, longitude: 121.5654, accuracy: 20 };
const GEO2 = { latitude: 25.0478, longitude: 121.517, accuracy: 15 };
const TILE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

fs.mkdirSync(TMP, { recursive: true });
fs.mkdirSync(ART, { recursive: true });
const FOOD1 = path.join(TMP, "food1.jpg");
const FOOD2 = path.join(TMP, "food2.jpg");
if (!fs.existsSync(FOOD1)) execFileSync("python3", ["-I", path.join(ROOT, "e2e/gen-image.py"), FOOD1, "7"]);
if (!fs.existsSync(FOOD2)) execFileSync("python3", ["-I", path.join(ROOT, "e2e/gen-image.py"), FOOD2, "21"]);
const FOOD3 = path.join(TMP, "food3.jpg");
if (!fs.existsSync(FOOD3)) execFileSync("python3", ["-I", path.join(ROOT, "e2e/gen-image.py"), FOOD3, "33"]);

// ---------- 小工具 ----------
const results = [];
const net = { tiles: [], violations: [], consoleErrors: [], expectedConsoleErrors: [], pageErrors: [] };
let blockingModel = false; // 故意擋住模型檔案期間，瀏覽器會印出的 ERR_FAILED 屬於預期內
let server = null;

class AssertionError extends Error {}
const assert = (c, msg) => {
  if (!c) throw new AssertionError(msg);
};
const eq = (a, b, msg) => assert(Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b), `${msg}（期望 ${JSON.stringify(b)}，實際 ${JSON.stringify(a)}）`);
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}（期望 ≈${b}，實際 ${a}）`);

let currentGroup = "";
async function test(name, fn, page) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ group: currentGroup, name, ok: true, ms: Date.now() - t0 });
    console.log(`  PASS  ${name}  (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    return true;
  } catch (e) {
    results.push({ group: currentGroup, name, ok: false, ms: Date.now() - t0, error: String(e.message ?? e).split("\n")[0] });
    console.log(`  FAIL  ${name}\n        ${String(e.message ?? e).split("\n")[0]}`);
    if (page) await shot(page, `FAIL-${currentGroup}-${results.length}`).catch(() => {});
    return false;
  }
}
const shot = (page, name) => page.screenshot({ path: path.join(ART, `${name}.png`) });

async function ensureServer() {
  try {
    const r = await fetch(BASE);
    if (r.ok) return;
  } catch {}
  server = spawn("npx", ["vite", "preview", "--port", "4173", "--strictPort"], { cwd: ROOT, stdio: "ignore" });
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      if ((await fetch(BASE)).ok) return;
    } catch {}
  }
  throw new Error("無法啟動 vite preview（請先執行 npm run build）");
}

async function launch({ dir, geo = GEO, grant = true, sw = "allow" } = {}) {
  const userDataDir = dir ?? fs.mkdtempSync(path.join(TMP, "prof-"));
  const ctx = await chromium.launchPersistentContext(userDataDir, {
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: "zh-TW",
    timezoneId: "Asia/Taipei",
    serviceWorkers: sw,
    permissions: grant ? ["geolocation", "camera"] : ["camera"],
    ...(grant ? { geolocation: geo } : {}),
  });
  // 網路稽核：除了本機與 OSM 圖磚，任何外連都記為違規並中止
  await ctx.route("**/*", (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") return route.continue();
    if (u.protocol === "data:" || u.protocol === "blob:") return route.continue();
    if (u.hostname === "tile.openstreetmap.org") {
      net.tiles.push({ url: req.url(), method: req.method(), referer: req.headers()["referer"] ?? null, hasBody: !!req.postData() });
      return route.fulfill({ status: 200, contentType: "image/png", body: TILE });
    }
    net.violations.push(`${req.method()} ${req.url()}`);
    return route.abort();
  });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  page.setDefaultTimeout(30_000);
  page.on("console", (m) => m.type() === "error" && (blockingModel ? net.expectedConsoleErrors : net.consoleErrors).push(m.text().slice(0, 200)));
  page.on("pageerror", (e) => net.pageErrors.push(`[${currentGroup}] ${String(e.message).slice(0, 200)} @ ${String(e.stack ?? "").split("\n").slice(1, 9).map((l) => l.trim().replace("http://localhost:4173/assets/", "").slice(0, 120)).join(" | ")}`));
  return { ctx, page, userDataDir };
}

const T = (id) => `[data-testid="${id}"]`;

async function dbDump(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const r = indexedDB.open("food-dex");
        r.onerror = () => reject(r.error);
        r.onsuccess = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains("foods")) return resolve([]);
          const q = db.transaction("foods").objectStore("foods").getAll();
          q.onsuccess = () => {
            resolve(
              q.result
                .map((f) => ({
                  id: f.id,
                  name: f.name,
                  category: f.category,
                  tags: f.tags,
                  note: f.note,
                  cutoutType: f.cutout.type,
                  cutoutSize: f.cutout.size,
                  originalType: f.original.type,
                  originalSize: f.original.size,
                  loc: f.location,
                  taste: f.taste ?? null,
                  createdAt: f.createdAt,
                }))
                .sort((a, b) => b.createdAt - a.createdAt),
            );
            db.close();
          };
        };
      }),
  );
}

const imagesLoaded = (page, sel) =>
  page.waitForFunction(
    (s) => {
      const imgs = [...document.querySelectorAll(s)];
      return imgs.length > 0 && imgs.every((i) => i.complete && i.naturalWidth > 0);
    },
    sel,
  );

const goHash = async (page, hash) => {
  await page.evaluate((h) => (location.hash = h), hash);
};

async function alphaStats(page, sel) {
  return page.evaluate(async (s) => {
    const img = document.querySelector(s);
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const x = c.getContext("2d");
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let t = 0,
      o = 0;
    for (let i = 3; i < d.length; i += 4) {
      if (d[i] < 16) t++;
      else if (d[i] > 240) o++;
    }
    const n = d.length / 4;
    const blob = await fetch(img.src).then((r) => r.blob());
    return { w: c.width, h: c.height, transparent: t / n, opaque: o / n, type: blob.type, bytes: blob.size };
  }, sel);
}

/** 內層元素的外框是否完全落在外層元素內（容許 1px 誤差）。回傳雙方座標方便除錯。 */
async function boxInside(page, innerSel, outerSel) {
  return page.evaluate(
    ([i, o]) => {
      const a = document.querySelector(i)?.getBoundingClientRect();
      const b = document.querySelector(o)?.getBoundingClientRect();
      if (!a || !b) return { ok: false, a: null, b: null };
      const f = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) });
      const ok = a.left >= b.left - 1 && a.top >= b.top - 1 && a.right <= b.right + 1 && a.bottom <= b.bottom + 1;
      return { ok, a: f(a), b: f(b) };
    },
    [innerSel, outerSel],
  );
}

async function toPreview(page, file) {
  await page.click(T("fab"));
  await page.waitForSelector(T("step-camera"));
  await page.setInputFiles(T("file-gallery"), file);
  await page.waitForSelector(T("step-processing"));
  await page.waitForSelector(T("step-preview"), { timeout: MODEL_TIMEOUT });
}

async function fillFormAndGoLocation(page, { name, cat, tags = [], custom, note }) {
  await page.click(T("preview-next"));
  await page.waitForSelector(T("step-form"));
  await page.fill(T("name-input"), name);
  if (cat) await page.click(T(`cat-${cat}`));
  for (const t of tags) await page.click(`.chip-btn:text-is("${t}")`);
  if (custom) {
    await page.fill('input[aria-label="自訂標籤"]', custom);
    await page.press('input[aria-label="自訂標籤"]', "Enter");
  }
  if (note) await page.fill(T("note-input"), note);
  await page.click(T("form-next"));
  await page.waitForSelector(T("step-location"));
}

// ===================================================================
// 群組 1：核心流程（含離線、重新啟動）
// ===================================================================
async function groupCore() {
  currentGroup = "core";
  console.log("\n[core] 核心流程");
  let { ctx, page, userDataDir } = await launch();
  await page.goto(BASE);
  await page.waitForSelector(T("screen-map"));
  const ST = {};

  await test("空白狀態：地圖頁顯示引導與 0 道美食", async () => {
    await page.waitForSelector(T("empty-state"));
    eq((await page.textContent(T("food-count"))).trim(), "0 道美食", "計數");
    await shot(page, "01-map-empty");
  }, page);

  await test("空白狀態：圖鑑頁顯示空白狀態、沒有圖鑑牆", async () => {
    await page.click(T("nav-collection"));
    await page.waitForSelector(T("screen-collection"));
    await page.waitForSelector(T("empty-state"));
    assert((await page.locator(T("wall")).count()) === 0, "不應顯示圖鑑牆");
    await shot(page, "02-collection-empty");
  }, page);

  await test("即時相機：開啟預覽 → 快門 → 進入去背處理", async () => {
    await page.click(T("fab"));
    await page.waitForSelector(T("step-camera"));
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent?.includes("對準食物"), T("camera-status"), { timeout: 15000 });
    assert(!(await page.locator(T("shutter")).isDisabled()), "快門應可按");
    await shot(page, "03-camera-live");
    await page.click(T("shutter"));
    await page.waitForSelector(T("step-processing"));
    const out = await Promise.race([
      page.waitForSelector(T("step-preview"), { timeout: MODEL_TIMEOUT }).then(() => "preview"),
      page.waitForSelector(T("processing-error"), { timeout: MODEL_TIMEOUT }).then(() => "error"),
    ]);
    ST.shutterOutcome = out; // 假相機是測試圖樣，不是食物；兩種結果都代表流程有回應
    await page.click(T("flow-close"));
    await page.click(T("confirm-ok"));
    await page.waitForFunction(() => !location.hash.includes("/add"));
  }, page);

  await test("主流程：選圖 → 去背 → 預覽（PNG 透明背景）", async () => {
    await page.click(T("fab"));
    await page.waitForSelector(T("step-camera"));
    await page.setInputFiles(T("file-gallery"), FOOD1);
    await page.waitForSelector(T("step-processing"));
    const txt = await page.textContent(T("processing-status")).catch(() => "");
    await shot(page, "04-processing");
    await page.waitForSelector(T("step-preview"), { timeout: MODEL_TIMEOUT });
    const s = await alphaStats(page, T("preview-img"));
    eq(s.type, "image/png", "去背輸出格式");
    assert(s.transparent > 0.01, `應有透明像素（${s.transparent.toFixed(3)}）`);
    assert(s.opaque > 0.1, `應保留食物主體（${s.opaque.toFixed(3)}）`);
    const fit = await boxInside(page, T("preview-img"), T("preview-stage"));
    assert(fit.ok, `預覽圖（去背後）不得超出預覽區：${JSON.stringify(fit)}`);
    await page.click(T("view-orig"));
    eq(await page.getAttribute(T("preview-img"), "data-view"), "orig", "切到原圖");
    const fitOrig = await boxInside(page, T("preview-img"), T("preview-stage"));
    assert(fitOrig.ok, `預覽圖（原圖）不得超出預覽區：${JSON.stringify(fitOrig)}`);
    await page.click(T("view-cut"));
    eq(await page.getAttribute(T("preview-img"), "data-view"), "cut", "切回去背");
    ST.alpha = s;
    ST.procText = txt;
    await shot(page, "05-preview");
  }, page);

  await test("命名：名稱必填、即時預覽、類別／標籤／備註", async () => {
    await page.click(T("preview-next"));
    await page.waitForSelector(T("step-form"));
    assert(await page.locator(T("form-next")).isDisabled(), "名稱為空時不能下一步");
    eq((await page.textContent(T("preview-name"))).trim(), "未命名", "未輸入時的預覽");
    await page.fill(T("name-input"), "巷口牛肉麵");
    eq((await page.textContent(T("preview-name"))).trim(), "巷口牛肉麵", "預覽同步名稱");
    assert(!(await page.locator(T("form-next")).isDisabled()), "輸入後可下一步");
    await page.click(T("cat-staple"));
    await page.click('.chip-btn:text-is("辣")');
    await page.click('.chip-btn:text-is("鹹")');
    await page.fill('input[aria-label="自訂標籤"]', "加蛋");
    await page.press('input[aria-label="自訂標籤"]', "Enter");
    await page.fill(T("note-input"), "  湯頭濃，記得加辣  ");
    // 好不好吃（選填）：預設都不選；可切換、再點一次取消
    assert((await page.textContent(T("form-taste-label"))).includes("選填"), "標示為選填");
    eq(await page.getAttribute(T("form-taste-good"), "aria-pressed"), "false", "預設未選 好吃");
    eq(await page.getAttribute(T("form-taste-bad"), "aria-pressed"), "false", "預設未選 不好吃");
    await page.click(T("form-taste-bad"));
    eq(await page.getAttribute(T("form-taste-bad"), "aria-pressed"), "true", "選了 不好吃");
    await page.click(T("form-taste-good"));
    eq(await page.getAttribute(T("form-taste-good"), "aria-pressed"), "true", "改選 好吃");
    eq(await page.getAttribute(T("form-taste-bad"), "aria-pressed"), "false", "兩個選項互斥");
    await page.click(T("form-taste-good"));
    eq(await page.getAttribute(T("form-taste-good"), "aria-pressed"), "false", "再點一次取消");
    await page.click(T("form-taste-good")); // 最後選「好吃」，之後檢查有存進資料庫
    await shot(page, "06-form");
    await page.click(T("form-next"));
    await page.waitForSelector(T("step-location"));
  }, page);

  await test("位置：取得 GPS（精度良好）並可儲存", async () => {
    await page.waitForSelector(T("loc-ready"), { timeout: 20000 });
    eq(await page.getAttribute(T("loc-ready"), "data-level"), "good", "精度等級");
    assert((await page.textContent(T("loc-accuracy"))).includes("±20"), "顯示精度 ±20");
    assert(!(await page.locator(T("save-btn")).isDisabled()), "可儲存");
    await shot(page, "07-location");
  }, page);

  await test("儲存：出現「找到新美食」並聚焦到地圖上的 pin", async () => {
    await page.click(T("save-btn"));
    await page.waitForSelector(T("success-modal"));
    eq((await page.textContent(T("success-name"))).trim(), "巷口牛肉麵", "彈窗名稱");
    assert(page.url().includes("#/map?focus="), "導向地圖並聚焦");
    await page.click(T("success-close"));
    await page.waitForSelector('.food-pin[title="巷口牛肉麵"]');
    await imagesLoaded(page, ".food-pin img");
    eq((await page.textContent(T("food-count"))).trim(), "1 道美食", "地圖計數");
    const src = await page.getAttribute(".food-pin img", "src");
    assert(src?.startsWith("blob:"), "pin 使用本機去背圖");
    await shot(page, "08-map-with-pin");
  }, page);

  await test("資料庫：圖片、名稱、位置、標籤存在同一筆記錄", async () => {
    const rows = await dbDump(page);
    eq(rows.length, 1, "筆數");
    const r = rows[0];
    ST.id = r.id;
    eq(r.name, "巷口牛肉麵", "名稱");
    eq(r.category, "staple", "類別");
    eq(r.tags, ["辣", "鹹", "加蛋"], "標籤");
    eq(r.taste, "good", "新增時選的「好吃」存進同一筆");
    eq(r.note, "湯頭濃，記得加辣", "備註已 trim");
    eq(r.cutoutType, "image/png", "去背圖格式");
    assert(r.cutoutSize > 2000, "去背圖有內容");
    eq(r.originalType, "image/jpeg", "原圖格式");
    eq(r.loc.source, "gps", "位置來源");
    near(r.loc.lat, GEO.latitude, 1e-6, "緯度");
    near(r.loc.lng, GEO.longitude, 1e-6, "經度");
    eq(r.loc.accuracy, 20, "精度");
  }, page);

  await test("圖鑑牆：顯示去背圖與名稱，點擊進入詳情（含位置）", async () => {
    await page.click(T("nav-collection"));
    await page.waitForSelector(T("wall"));
    eq(await page.locator(T("wall-item")).count(), 1, "牆上項目數");
    eq((await page.textContent(T("wall-name"))).trim(), "巷口牛肉麵", "牆上名稱");
    await imagesLoaded(page, `${T("wall")} img`);
    eq((await page.textContent(T("wall-count"))).trim(), "1 道", "牆上計數");
    await shot(page, "09-wall");
    await page.click(T("wall-item"));
    await page.waitForSelector(T("screen-detail"));
    eq(await page.getAttribute(T("screen-detail"), "data-id"), ST.id, "詳情對應同一筆");
    eq(await page.inputValue(T("detail-name")), "巷口牛肉麵", "詳情名稱");
    const loc = await page.textContent(T("detail-loc"));
    assert(loc.includes("25.03300, 121.56540") && loc.includes("GPS") && loc.includes("±20"), `詳情位置：${loc}`);
    await page.waitForSelector(`${T("mini-map")} .food-pin`);
    await shot(page, "10-detail");
  }, page);

  await test("改名：圖鑑牆、地圖 pin、資料庫同步；空名稱被拒絕並還原", async () => {
    await page.fill(T("detail-name"), "紅燒牛肉麵");
    await page.press(T("detail-name"), "Tab");
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="toast"]')].some((t) => t.textContent.includes("已更新名稱")));
    await goHash(page, "#/collection");
    await page.waitForSelector(T("wall"));
    eq((await page.textContent(T("wall-name"))).trim(), "紅燒牛肉麵", "牆上改名");
    await goHash(page, "#/map");
    await page.waitForSelector('.food-pin[title="紅燒牛肉麵"]');
    eq(await page.locator('.food-pin[title="巷口牛肉麵"]').count(), 0, "舊名稱 pin 不存在");
    eq((await dbDump(page))[0].name, "紅燒牛肉麵", "資料庫改名");
    await goHash(page, `#/food/${ST.id}`);
    await page.waitForSelector(T("detail-name"));
    await page.fill(T("detail-name"), "   ");
    await page.press(T("detail-name"), "Tab");
    await page.waitForSelector(T("detail-name-error"));
    eq(await page.inputValue(T("detail-name")), "紅燒牛肉麵", "輸入框還原");
    eq((await dbDump(page))[0].name, "紅燒牛肉麵", "資料庫未被空名稱覆蓋");
  }, page);

  await test("新增第二筆（不同位置）並同步到地圖、圖鑑", async () => {
    await ctx.setGeolocation(GEO2);
    await goHash(page, "#/map");
    await page.waitForSelector(T("screen-map"));
    await toPreview(page, FOOD2);
    await fillFormAndGoLocation(page, { name: "芒果冰", cat: "dessert", tags: ["甜", "冷"] });
    await page.waitForSelector(T("loc-ready"), { timeout: 20000 });
    await page.click(T("save-btn"));
    await page.waitForSelector(T("success-modal"));
    await page.click(T("success-close"));
    await page.waitForSelector('.food-pin[title="芒果冰"]');
    eq(await page.locator(".food-pin").count(), 2, "地圖 pin 數");
    const rows = await dbDump(page);
    eq(rows.map((r) => r.name), ["芒果冰", "紅燒牛肉麵"], "資料庫順序（新→舊）");
    near(rows[0].loc.lat, GEO2.latitude, 1e-6, "第二筆緯度");
    assert(Math.abs(rows[0].loc.lat - rows[1].loc.lat) > 0.01, "兩筆位置不同");
    ST.id2 = rows[0].id;
    await goHash(page, "#/collection");
    await page.waitForSelector(T("wall"));
    eq(await page.locator(T("wall-item")).count(), 2, "牆上項目數");
    eq((await page.locator(T("wall-name")).first().textContent()).trim(), "紅燒牛肉麵", "預設「手帳」：舊→新");
    await page.click(T("sort-new"));
    eq((await page.locator(T("wall-name")).first().textContent()).trim(), "芒果冰", "最新：新→舊");
    await page.click(T("sort-name"));
    const names = await page.locator(T("wall-name")).allTextContents();
    eq([...names].sort((a, b) => a.localeCompare(b, "zh-Hant")), names.map((s) => s), "名稱排序");
    await shot(page, "11-wall-two");
  }, page);

  await test("刪除：取消不動資料、確認後地圖／圖鑑／資料庫同步移除", async () => {
    await goHash(page, `#/food/${ST.id2}`);
    await page.waitForSelector(T("detail-delete"));
    await page.click(T("detail-delete"));
    await page.click(T("confirm-cancel"));
    eq((await dbDump(page)).length, 2, "取消後仍是 2 筆");
    await page.click(T("detail-delete"));
    await page.click(T("confirm-ok"));
    await page.waitForSelector(T("wall"));
    eq(await page.locator(T("wall-item")).count(), 1, "牆上剩 1");
    eq((await dbDump(page)).length, 1, "資料庫剩 1");
    await goHash(page, "#/map");
    await page.waitForSelector('.food-pin[title="紅燒牛肉麵"]');
    eq(await page.locator(".food-pin").count(), 1, "地圖剩 1 個 pin");
    await goHash(page, `#/food/${ST.id2}`);
    await page.waitForSelector(T("screen-detail-missing"));
  }, page);

  await test("離線：App 可開啟；模型已快取，離線也能「重新去背」", async () => {
    await goHash(page, "#/collection");
    const sw = await page.evaluate(async () => {
      const r = await navigator.serviceWorker.ready;
      const keys = await caches.keys();
      let hasModel = false;
      for (const k of keys) {
        const reqs = await (await caches.open(k)).keys();
        if (reqs.some((q) => q.url.includes("bgremoval/resources.json"))) hasModel = true;
      }
      return { state: r.active?.state, controlled: !!navigator.serviceWorker.controller, hasModel };
    });
    eq(sw.state, "activated", "Service Worker 狀態");
    assert(sw.hasModel, "去背模型資源已進快取");
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForSelector(T("screen-collection"));
    await page.waitForSelector(T("wall"));
    eq((await page.locator(T("wall-name")).first().textContent()).trim(), "紅燒牛肉麵", "離線仍讀到資料");
    await page.click(T("wall-item"));
    await page.waitForSelector(T("detail-reprocess"));
    await page.click(T("detail-reprocess"));
    await page.waitForSelector(T("step-processing"));
    await page.waitForFunction(
      () => [...document.querySelectorAll('[data-testid="toast"]')].some((t) => t.textContent.includes("已重新去背")) || document.querySelector('[data-testid="processing-error"]'),
      null,
      { timeout: MODEL_TIMEOUT },
    );
    assert(!(await page.locator(T("processing-error")).count()), "離線重新去背不應失敗");
    await page.waitForSelector(T("detail-name"));
    await ctx.setOffline(false);
    const row = (await dbDump(page))[0];
    assert(row.cutoutSize > 2000, "重新去背後圖片仍有效");
    eq(row.name, "紅燒牛肉麵", "名稱不受影響");
    near(row.loc.lat, GEO.latitude, 1e-6, "位置不受影響");
  }, page);

  await test("儲存持久化：navigator.storage.persist 結果（資訊）", async () => {
    ST.persisted = await page.evaluate(() => navigator.storage?.persisted?.());
  }, page);

  // ---- 重新啟動 ----
  await ctx.close();
  console.log("  (關閉瀏覽器，模擬重新啟動 App)");
  ({ ctx, page } = await launch({ dir: userDataDir, geo: GEO2 }));
  await page.goto(BASE);
  await page.waitForSelector(T("screen-map"));

  await test("重新啟動後：地圖 pin、圖鑑牆、詳情與位置全部還在", async () => {
    await page.waitForSelector('.food-pin[title="紅燒牛肉麵"]');
    await imagesLoaded(page, ".food-pin img");
    eq((await page.textContent(T("food-count"))).trim(), "1 道美食", "地圖計數");
    await page.click(T("nav-collection"));
    await page.waitForSelector(T("wall"));
    await imagesLoaded(page, `${T("wall")} img`);
    eq((await page.locator(T("wall-name")).first().textContent()).trim(), "紅燒牛肉麵", "牆上名稱");
    await page.click(T("wall-item"));
    await page.waitForSelector(T("detail-name"));
    eq(await page.getAttribute(T("screen-detail"), "data-id"), ST.id, "仍是同一筆");
    const loc = await page.textContent(T("detail-loc"));
    assert(loc.includes("25.03300, 121.56540"), `位置仍是原本座標：${loc}`);
    eq(await page.inputValue(T("detail-note")), "湯頭濃，記得加辣", "備註仍在");
    await shot(page, "12-after-restart");
  }, page);

  await ctx.close();
  fs.writeFileSync(path.join(ART, "core-info.json"), JSON.stringify(ST, null, 2));
}

// ===================================================================
// 群組 2：定位權限被拒絕 → 手動選點
// ===================================================================
async function groupDenied() {
  currentGroup = "denied";
  console.log("\n[denied] 定位權限被拒絕");
  const { ctx, page } = await launch({ grant: false });
  await page.goto(BASE);
  await page.waitForSelector(T("screen-map"));

  await test("定位被拒：顯示原因與手動選點提示，儲存鈕停用", async () => {
    await toPreview(page, FOOD1);
    await fillFormAndGoLocation(page, { name: "手動選點的飯糰" });
    await page.waitForSelector(T("loc-error"), { timeout: 20000 });
    eq(await page.getAttribute(T("loc-error"), "data-kind"), "denied", "錯誤類型");
    assert((await page.textContent(T("loc-error"))).includes("權限"), "說明包含權限");
    assert(await page.locator(T("save-btn")).isDisabled(), "尚未選點時不可儲存");
    await shot(page, "13-loc-denied");
  }, page);

  await test("手動選點：點地圖後可儲存，來源標記為 manual", async () => {
    await page.locator(T("loc-map")).click({ position: { x: 190, y: 160 } });
    await page.waitForSelector(T("loc-manual"));
    assert(!(await page.locator(T("save-btn")).isDisabled()), "選點後可儲存");
    await page.click(T("save-btn"));
    await page.waitForSelector(T("success-modal"));
    await page.click(T("success-detail"));
    await page.waitForSelector(T("detail-loc"));
    assert((await page.textContent(T("detail-loc"))).includes("手動選點"), "詳情標示手動選點");
    const r = (await dbDump(page))[0];
    eq(r.loc.source, "manual", "來源");
    eq(r.loc.accuracy, null, "手動選點沒有精度");
    assert(Number.isFinite(r.loc.lat) && Number.isFinite(r.loc.lng), "座標有效");
  }, page);
  await ctx.close();
}

// ===================================================================
// 群組 3：精度不足
// ===================================================================
async function groupPoor() {
  currentGroup = "poor";
  console.log("\n[poor] 定位精度不足");
  const { ctx, page } = await launch({ geo: { latitude: 25.033, longitude: 121.5654, accuracy: 1500 } });
  await page.goto(BASE);
  await page.waitForSelector(T("screen-map"));

  await test("精度 ±1500 m：先顯示定位中，再提示精度不足並調整儲存鈕文字", async () => {
    await toPreview(page, FOOD1);
    await fillFormAndGoLocation(page, { name: "精度測試" });
    await page.waitForSelector(T("loc-locating"));
    await page.waitForSelector(T("loc-ready"), { timeout: 25000 });
    eq(await page.getAttribute(T("loc-ready"), "data-level"), "poor", "精度等級");
    await page.waitForSelector(T("loc-poor"));
    eq((await page.textContent(T("save-btn"))).trim(), "精度不足，仍要儲存", "儲存鈕文字");
    await shot(page, "14-loc-poor");
  }, page);

  await test("重新定位：精度變好後警告消失", async () => {
    await ctx.setGeolocation({ latitude: 25.034, longitude: 121.566, accuracy: 10 });
    await page.click(T("loc-retry"));
    await page.waitForSelector(`${T("loc-ready")}[data-level="good"]`, { timeout: 25000 });
    eq(await page.locator(T("loc-poor")).count(), 0, "警告已消失");
    eq((await page.textContent(T("save-btn"))).trim(), "儲存到圖鑑", "儲存鈕文字還原");
  }, page);

  await test("放棄新增：需確認，且不會寫入任何資料", async () => {
    await page.click(T("flow-close"));
    await page.waitForSelector(T("confirm-dialog"));
    await page.click(T("confirm-ok"));
    await page.waitForFunction(() => !location.hash.includes("/add"));
    eq((await dbDump(page)).length, 0, "資料庫沒有任何記錄");
  }, page);
  await ctx.close();
}

// ===================================================================
// 群組 4：去背失敗、重試、壞圖片
// ===================================================================
async function groupFailure() {
  currentGroup = "failure";
  console.log("\n[failure] 去背失敗與重試");
  const { ctx, page } = await launch({ sw: "block" }); // 不啟用 SW，才攔得到模型請求
  await page.goto(BASE);
  await page.waitForSelector(T("screen-map"));

  await test("模型檔案載入失敗：顯示錯誤，修復後按「重新處理」成功", async () => {
    blockingModel = true;
    await page.route("**/bgremoval/resources.json", (r) => r.abort());
    await page.click(T("fab"));
    await page.waitForSelector(T("step-camera"));
    await page.setInputFiles(T("file-gallery"), FOOD1);
    await page.waitForSelector(T("processing-error"), { timeout: 60000 });
    assert((await page.textContent(T("processing-error"))).includes("找不到去背模型"), "錯誤訊息");
    await shot(page, "15-processing-error");
    await page.unroute("**/bgremoval/resources.json");
    blockingModel = false;
    await page.click(T("retry-btn"));
    await page.waitForSelector(T("step-preview"), { timeout: MODEL_TIMEOUT });
  }, page);

  await test("預覽頁「重新處理」：回到處理中並再次得到結果", async () => {
    await page.click(T("reprocess-btn"));
    await page.waitForSelector(T("step-processing"));
    await page.waitForSelector(T("step-preview"), { timeout: MODEL_TIMEOUT });
    const s = await alphaStats(page, T("preview-img"));
    assert(s.transparent > 0.01 && s.opaque > 0.1, "重新處理後結果有效");
  }, page);

  await test("壞圖片（不是圖片的檔案）：顯示無法讀取，可返回重拍", async () => {
    await page.click(T("flow-close"));
    await page.click(T("confirm-ok"));
    await page.waitForFunction(() => !location.hash.includes("/add"));
    await page.click(T("fab"));
    await page.waitForSelector(T("step-camera"));
    await page.setInputFiles(T("file-gallery"), { name: "bad.jpg", mimeType: "image/jpeg", buffer: Buffer.from("this is not an image") });
    await page.waitForSelector(T("processing-error"), { timeout: 30000 });
    assert((await page.textContent(T("processing-error"))).includes("無法讀取"), "錯誤訊息");
    await page.click(T("processing-back"));
    await page.waitForSelector(T("step-camera"));
  }, page);
  await ctx.close();
}


// ===================================================================
// 群組 5：任務與獎勵（跨日、時鐘、成就、兌換、核銷、退點、履約、故障、重啟、遷移）
// ===================================================================
// 時間控制：只位移 Date（不動計時器），所以可以模擬「換日」「調回時鐘」而不影響 App 的逾時邏輯。
// startMs：第一次載入（還沒呼叫 setNow）時就使用的假時間。
// 一定要給：獎勵系統會記住「看過的最晚時間」防止調回時鐘；若第一次載入用的是真實時間，
// 而測試固定的日期（2026-11-15）早於真實日期，之後所有「現在」都會被當成調回時鐘而改用真實時間。
const TIME_SHIM = (startMs) => {
  const RD = Date;
  const real = RD.now.bind(RD);
  let off = 0;
  try {
    const saved = localStorage.getItem("__e2e_off");
    off = saved != null ? Number(saved) : startMs ? startMs - real() : 0;
  } catch {}
  class FD extends RD {
    constructor(...a) {
      if (a.length === 0) super(real() + off);
      else super(...a);
    }
    static now() {
      return real() + off;
    }
  }
  globalThis.Date = FD;
  globalThis.__e2eSetNow = (ms) => {
    off = ms - real();
    try {
      localStorage.setItem("__e2e_off", String(off));
    } catch {}
  };
  // 模擬獎勵資料庫故障（只影響 food-dex-rewards；食物資料庫不受影響）
  const open = indexedDB.open.bind(indexedDB);
  indexedDB.open = (name, ...rest) => {
    if (name === "food-dex-rewards" && localStorage.getItem("__e2e_rdb_fail")) throw new DOMException("simulated failure", "UnknownError");
    return open(name, ...rest);
  };
};

const setNow = (page, iso) => page.evaluate((ms) => window.__e2eSetNow(ms), Date.parse(iso));

async function rdbDump(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const r = indexedDB.open("food-dex-rewards");
        r.onerror = () => reject(r.error);
        r.onsuccess = () => {
          const db = r.result;
          const names = [...db.objectStoreNames];
          const out = {};
          const tx = db.transaction(names);
          let n = names.length;
          names.forEach((nm) => {
            const q = tx.objectStore(nm).getAll();
            q.onsuccess = () => {
              out[nm] = q.result;
              if (--n === 0) {
                db.close();
                resolve(out);
              }
            };
          });
        };
      }),
  );
}

async function groupRewards() {
  currentGroup = "rewards";
  console.log("\n[rewards] 任務與獎勵");
  const dir = fs.mkdtempSync(path.join(TMP, "prof-rw-"));
  let { ctx, page } = await launch({ dir });
  await ctx.addInitScript(TIME_SHIM, Date.parse("2026-11-15T10:00:00+08:00"));
  page.setDefaultTimeout(30_000);
  // 點數：分頁畫面右上角的小標籤（points-balance），或「收藏點數」頁的大數字（balance-num）
  const balance = async () => {
    const el = page.locator(`${T("points-balance")}, ${T("balance-num")}`).first();
    await el.waitFor();
    return Number(((await el.textContent()) ?? "").replace(/[^\d-]/g, ""));
  };
  const visit = async (hash, sel) => {
    await goHash(page, hash);
    await page.waitForSelector(sel);
  };
  const quest = (id, day = "2026-11-15") => `${T("quest")}[data-quest="${id}"][data-day="${day}"]`;
  const toastWith = (text) => page.waitForSelector(`${T("toast")}:has-text("${text}")`, { timeout: 15000 });
  const addFood = async (file, name) => {
    await toPreview(page, file);
    await fillFormAndGoLocation(page, { name });
    await page.waitForSelector(T("loc-ready"), { timeout: 20000 });
    await page.click(T("save-btn"));
    await page.waitForSelector(T("success-modal"));
    await page.click(T("success-close"));
  };
  const bodyText = () => page.evaluate(() => document.body.innerText);

  // 固定「現在」= 2026-11-15 10:00（台北）
  await page.goto(BASE);
  await page.waitForSelector(T("screen-map"));
  await setNow(page, "2026-11-15T10:00:00+08:00");
  await page.reload();
  await page.waitForSelector(T("screen-map"));

  await test("空白狀態：任務 4 個且進度為 0、點數 0、沒有徽章；點數／票券頁顯示空白狀態", async () => {
    await page.click(T("nav-quests"));
    await page.waitForSelector(T("quest-list"));
    eq(await page.locator(T("quest")).count(), 4, "每日任務數");
    for (const st of await page.locator(T("quest")).evaluateAll((els) => els.map((e) => e.dataset.state))) eq(st, "progress", "初始狀態");
    eq(await balance(), 0, "點數");
    eq(await page.locator(T("quest-badge")).count(), 0, "沒有徽章");
    assert(/13 小時|14 小時/.test(await page.textContent(T("reset-countdown"))), "重置倒數約 14 小時（台北 10:00 → 隔天 00:00）");
    assert((await page.textContent(T("reset-line"))).includes("台北時間"), "標示重置時區");
    await shot(page, "r01-quests-empty");
    await visit("/points", T("screen-points"));
    await page.waitForSelector(T("empty-state"));
    await visit("/wallet", T("screen-wallet"));
    await page.waitForSelector(T("empty-state"));
  }, page);

  await test("新增第一道美食：既有流程照常（地圖 pin）＋提示任務完成與解鎖成就＋徽章 2", async () => {
    await visit("/map", T("screen-map"));
    await addFood(FOOD1, "巷口牛肉麵");
    await page.waitForSelector('.food-pin[title="巷口牛肉麵"]');
    await toastWith("任務完成");
    await toastWith("解鎖成就：第一口");
    eq((await page.textContent(T("quest-badge"))).trim(), "2", "徽章（今日第一口＋嚐鮮時間）");
    eq((await page.textContent(T("food-count"))).trim(), "1 道美食", "計數");
    await shot(page, "r02-after-first-save");
  }, page);

  await test("任務頁：進度與狀態與資料一致（可領取 2、進行中 2），點數 20（成就獎勵）", async () => {
    await visit("/quests", T("quest-list"));
    eq(await page.getAttribute(quest("collect-1"), "data-state"), "claimable", "今日第一口");
    eq(await page.getAttribute(quest("new-name-1"), "data-state"), "claimable", "嚐鮮時間");
    eq(await page.getAttribute(quest("collect-3"), "data-state"), "progress", "美食收集家");
    eq((await page.textContent(`${quest("collect-3")} ${T("quest-progress")}`)).trim(), "1/3", "收集家進度");
    eq((await page.textContent(`${quest("places-2")} ${T("quest-progress")}`)).trim(), "1/2", "不同地點進度");
    eq(await balance(), 20, "點數");
    const d = await rdbDump(page);
    eq(d.events.length, 1, "事件數");
    assert(d.events[0].valid && d.events[0].newName && d.events[0].gpsOk, "事件判定");
    assert(!JSON.stringify(d).includes("牛肉麵"), "資料庫沒有存名稱明文");
    await shot(page, "r03-quests-claimable");
  }, page);

  await test("領取：連點兩下只入帳一次；已領取後按鈕變為「已領取」；重新整理後仍是已領取", async () => {
    await page.dblclick(`${quest("new-name-1")} ${T("quest-claim")}`);
    await page.waitForSelector(`${quest("new-name-1")}[data-state="claimed"]`);
    await page.click(`${quest("collect-1")} ${T("quest-claim")}`);
    await page.waitForSelector(`${quest("collect-1")}[data-state="claimed"]`);
    await toastWith("領取成功");
    eq(await balance(), 45, "20 + 15 + 10");
    await page.reload();
    await page.waitForSelector(`${quest("collect-1")}[data-state="claimed"]`);
    assert(await page.locator(`${quest("collect-1")} ${T("quest-claimed")}`).isDisabled(), "已領取按鈕不可按");
    const d = await rdbDump(page);
    const idems = d.ledger.map((e) => e.idem).sort();
    eq(idems, ["ach:first-collect", "quest:2026-11-15:collect-1", "quest:2026-11-15:new-name-1"], "每個獎勵只入帳一次");
    eq(d.ledger.at(-1).balanceAfter, d.ledger.reduce((n, e) => n + e.amount, 0), "餘額 = 流水帳加總");
    eq(await page.locator(T("quest-badge")).count(), 0, "徽章消失");
  }, page);

  await test("重複照片：仍存進圖鑑，但不計入任務並說明原因", async () => {
    await visit("/map", T("screen-map"));
    await addFood(FOOD1, "牛肉麵二號");
    await toastWith("不計入任務：同一張照片");
    eq((await page.textContent(T("food-count"))).trim(), "2 道美食", "圖鑑仍收下這筆");
    await visit("/quests", T("quest-list"));
    eq((await page.textContent(`${quest("collect-3")} ${T("quest-progress")}`)).trim(), "1/3", "進度沒有增加");
    assert((await page.textContent(T("not-counted"))).includes("同一張照片"), "顯示不計入原因");
    const d = await rdbDump(page);
    eq(d.events.length, 2, "兩個事件");
    eq(d.events.filter((e) => e.valid).length, 1, "只有一個有效");
    eq(d.events.find((e) => !e.valid).invalidReason, "dup-image", "原因");
    await shot(page, "r04-dup-not-counted");
  }, page);

  await test("不同地點：GPS 換到 3 公里外再新增 → 「走出舒適圈」完成（先不領，留給換日測試）", async () => {
    await ctx.setGeolocation(GEO2);
    await visit("/map", T("screen-map"));
    await addFood(FOOD2, "珍珠奶茶");
    await visit("/quests", T("quest-list"));
    eq(await page.getAttribute(quest("places-2"), "data-state"), "claimable", "不同地點");
    eq((await page.textContent(`${quest("places-2")} ${T("quest-progress")}`)).trim(), "2/2", "進度");
    eq((await page.textContent(`${quest("collect-3")} ${T("quest-progress")}`)).trim(), "2/3", "收集家");
    eq(await page.getAttribute(quest("new-name-1"), "data-state"), "claimed", "嚐鮮仍是已領取（同一天不會再領）");
  }, page);

  await test("成就頁：已解鎖／未解鎖、進度與篩選", async () => {
    await visit("/achievements", T("ach-list"));
    eq((await page.textContent(T("ach-summary"))).trim(), "已解鎖 1/10", "摘要");
    eq(await page.getAttribute(`${T("ach")}[data-ach="first-collect"]`, "data-unlocked"), "true", "第一口");
    eq(await page.getAttribute(`${T("ach")}[data-ach="collect-5"]`, "data-unlocked"), "false", "小有收穫");
    eq((await page.textContent(`${T("ach")}[data-ach="collect-5"] ${T("ach-progress")}`)).trim(), "2/5", "進度");
    eq((await page.textContent(`${T("ach")}[data-ach="places-3"] ${T("ach-progress")}`)).trim(), "2/3", "地點進度");
    await page.click(T("ach-filter-unlocked"));
    eq(await page.locator(T("ach")).count(), 1, "已解鎖篩選");
    await page.click(T("ach-filter-locked"));
    eq(await page.locator(T("ach")).count(), 9, "未解鎖篩選");
    await page.click(T("ach-filter-all"));
    await shot(page, "r05-achievements");
  }, page);

  await test("獎勵中心：活動已結束／尚未開始／已兌換完畢／點數不足的狀態與按鈕", async () => {
    await visit("/rewards", T("reward-list"));
    const av = (id) => page.getAttribute(`${T("reward-card")}[data-reward="${id}"]`, "data-avail");
    eq(await av("demo-event-ended"), "ended", "已結束");
    eq(await av("demo-event-upcoming"), "not-started", "尚未開始");
    eq(await av("demo-souvenir-soldout"), "sold-out", "已兌換完畢");
    eq(await av("demo-coupon-dumpling"), "insufficient", "點數不足（45 < 60）");
    assert((await page.textContent(T("demo-banner"))).includes("示範資料"), "標示示範資料");
    for (const [id, text] of [["demo-event-ended", "活動已結束"], ["demo-event-upcoming", "活動尚未開始"], ["demo-souvenir-soldout", "已兌換完畢"]]) {
      await visit(`/rewards/${id}`, T("screen-reward-detail"));
      await page.waitForSelector(`${T("redeem-btn")}:disabled`);
      eq((await page.textContent(T("redeem-btn"))).trim(), text, `${id} 按鈕文字`);
    }
    await visit("/rewards/demo-coupon-dumpling", T("screen-reward-detail"));
    await page.waitForSelector(`${T("redeem-btn")}:disabled`);
    assert((await page.textContent(T("avail-note"))).includes("還差 15 點"), "顯示還差多少點");
    for (const k of ["fact-merchant", "fact-outlets", "fact-cost", "fact-stock", "fact-event"]) assert((await page.textContent(T(k))).trim().length > 0, `${k} 有內容`);
    await shot(page, "r06-reward-detail-insufficient");
  }, page);

  await test("示範工具加點：+100 點，帳本對帳通過，點數明細出現「調整」", async () => {
    await visit("/demo", T("screen-demo"));
    await page.click(T("demo-grant"));
    await toastWith("已加 100 點");
    await visit("/points", T("ledger"));
    eq(await balance(), 145, "點數");
    eq(await page.locator(`${T("ledger-row")}[data-type="adjust"]`).count(), 1, "調整紀錄");
    assert((await page.textContent(T("ledger-check"))).includes("通過"), "對帳通過");
    await shot(page, "r07-points-ledger");
  }, page);

  let voucherId = "";
  await test("兌換：連點確認只扣一次點、發出示範票券（代碼＋QR＋示範標示），庫存 -1", async () => {
    await visit("/rewards/demo-coupon-dumpling", T("screen-reward-detail"));
    await page.waitForSelector(`${T("redeem-btn")}:not(:disabled)`);
    await page.click(T("redeem-btn"));
    await page.waitForSelector(T("confirm-dialog"));
    await page.dblclick(T("confirm-ok"));
    await page.waitForSelector(T("screen-voucher"));
    voucherId = await page.getAttribute(T("screen-voucher"), "data-id");
    eq((await page.textContent(T("voucher-status"))).trim(), "未使用", "狀態");
    assert(/^DEMO-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test((await page.textContent(T("voucher-code"))).trim()), "示範代碼格式");
    assert((await page.locator(`${T("voucher-qr")} svg`).count()) === 1, "有 QR Code");
    assert((await page.textContent(T("voucher-qr"))).includes("DEMO"), "QR 上有 DEMO 浮水印");
    assert((await page.textContent(T("demo-banner"))).includes("不可在任何店家使用"), "票券標示不可使用");
    const d = await rdbDump(page);
    eq(d.redemptions.length, 1, "只有一張票券");
    eq(d.ledger.filter((e) => e.type === "spend").length, 1, "只扣一次");
    eq(d.ledger.at(-1).balanceAfter, 85, "餘額 145 - 60");
    await visit("/rewards", T("reward-list"));
    assert((await page.textContent(`${T("reward-card")}[data-reward="demo-coupon-dumpling"] ${T("reward-stock")}`)).includes("剩 19/20"), "庫存 19/20");
    await shot(page, "r08-voucher");
    await visit(`/wallet/${voucherId}`, T("screen-voucher"));
  }, page);

  await test("取消兌換並退點：點數退回、庫存回補、票券作廢、不能再取消", async () => {
    await visit(`/wallet/${voucherId}`, T("screen-voucher"));
    await page.click(T("cancel-redeem"));
    await page.click(T("confirm-ok"));
    await page.waitForSelector(`${T("voucher-status")}:has-text("已退點")`);
    assert((await page.locator(T("cancel-redeem")).count()) === 0, "退點後沒有取消按鈕");
    assert((await page.getAttribute(T("voucher-qr"), "class")).includes("dim"), "QR 變灰");
    await visit("/points", T("ledger"));
    eq(await balance(), 145, "退回 60 點");
    eq(await page.locator(`${T("ledger-row")}[data-type="refund"]`).count(), 1, "退點紀錄");
    await visit("/rewards", T("reward-list"));
    assert((await page.textContent(`${T("reward-card")}[data-reward="demo-coupon-dumpling"] ${T("reward-stock")}`)).includes("剩 20/20"), "庫存回補");
    const d = await rdbDump(page);
    eq(d.ledger.at(-1).balanceAfter, d.ledger.reduce((n, e) => n + e.amount, 0), "帳本一致");
  }, page);

  await test("示範店家核銷：PIN 錯誤被拒；正確核銷成功；重複核銷被拒；已使用後不可取消", async () => {
    await visit("/rewards/demo-coupon-dumpling", T("screen-reward-detail"));
    await page.waitForSelector(`${T("redeem-btn")}:not(:disabled)`);
    await page.click(T("redeem-btn"));
    await page.click(T("confirm-ok"));
    await page.waitForSelector(T("screen-voucher"));
    voucherId = await page.getAttribute(T("screen-voucher"), "data-id");
    await page.click(T("to-merchant"));
    await page.waitForSelector(T("merchant-record"));
    await page.fill(T("merchant-pin"), "0000");
    await page.click(T("merchant-use"));
    await page.waitForSelector(`${T("merchant-result")}:has-text("店家或 PIN 不正確")`);
    await page.fill(T("merchant-pin"), "1111");
    await page.click(T("merchant-use"));
    await page.waitForSelector(`${T("merchant-result")}:has-text("核銷成功")`);
    await page.click(T("merchant-use"));
    await page.waitForSelector(`${T("merchant-result")}:has-text("已經使用過")`);
    await visit(`/wallet/${voucherId}`, T("screen-voucher"));
    eq((await page.textContent(T("voucher-status"))).trim(), "已使用", "狀態");
    assert((await page.locator(T("cancel-redeem")).count()) === 0, "已使用不可取消");
    const d = await rdbDump(page);
    eq(d.redemptions.find((r) => r.id === voucherId).status, "used", "資料庫狀態");
    await shot(page, "r09-voucher-used");
  }, page);

  await test("別家店家無法核銷這張券；查無代碼會提示", async () => {
    await visit("/rewards/demo-coupon-drink", T("screen-reward-detail"));
    await visit("/demo", T("screen-demo"));
    await page.click(T("demo-grant"));
    await visit("/rewards/demo-coupon-drink", T("screen-reward-detail"));
    await page.waitForSelector(`${T("redeem-btn")}:not(:disabled)`);
    await page.click(T("redeem-btn"));
    await page.click(T("confirm-ok"));
    await page.waitForSelector(T("screen-voucher"));
    await page.click(T("to-merchant"));
    await page.waitForSelector(T("merchant-record"));
    await page.selectOption(T("merchant-select"), "m-steam"); // 這張是月見甜品工房的券
    await page.fill(T("merchant-pin"), "1111");
    await page.click(T("merchant-use"));
    await page.waitForSelector(`${T("merchant-result")}:has-text("不屬於這間店家")`);
    await page.fill(T("merchant-code"), "DEMO-ZZZZ-2222");
    await page.click(T("merchant-lookup"));
    await page.waitForSelector(`${T("merchant-result")}:has-text("查無此代碼")`);
  }, page);

  await test("紀念品：已兌換 → 待領取 → 已完成；全程沒有「已出貨」，也不蒐集收件資料", async () => {
    await visit("/demo", T("screen-demo"));
    await page.click(T("demo-grant"));
    await page.click(T("demo-grant"));
    await visit("/rewards/demo-souvenir-keychain", T("screen-reward-detail"));
    assert((await page.locator("input, textarea").count()) === 0, "兌換頁沒有任何輸入欄位（不收地址／電話）");
    assert((await page.textContent(T("screen-reward-detail"))).includes("沒有宅配"), "說明自取、無宅配");
    await page.waitForSelector(`${T("redeem-btn")}:not(:disabled)`);
    await page.click(T("redeem-btn"));
    await page.click(T("confirm-ok"));
    await page.waitForSelector(T("screen-voucher"));
    const id = await page.getAttribute(T("screen-voucher"), "data-id");
    eq((await page.textContent(T("voucher-status"))).trim(), "已兌換", "兌換後");
    let texts = [await bodyText()];
    await page.click(T("to-merchant"));
    await page.waitForSelector(T("merchant-record"));
    await page.selectOption(T("merchant-select"), "m-dex");
    await page.fill(T("merchant-pin"), "4444");
    assert(await page.locator(T("merchant-pickup")).isDisabled(), "未備妥前不能直接標記領取完成");
    await page.click(T("merchant-ready"));
    await page.waitForSelector(`${T("merchant-result")}:has-text("待領取")`);
    texts.push(await bodyText());
    await visit(`/wallet/${id}`, T("screen-voucher"));
    eq((await page.textContent(T("voucher-status"))).trim(), "待領取", "備妥後");
    assert((await page.locator(T("cancel-redeem")).count()) === 0, "備妥後不可取消");
    await page.click(T("to-merchant"));
    await page.waitForSelector(T("merchant-record"));
    await page.selectOption(T("merchant-select"), "m-dex");
    await page.fill(T("merchant-pin"), "4444");
    await page.click(T("merchant-pickup"));
    await page.waitForSelector(`${T("merchant-result")}:has-text("領取完成")`);
    await visit(`/wallet/${id}`, T("screen-voucher"));
    eq((await page.textContent(T("voucher-status"))).trim(), "已完成", "完成");
    texts.push(await bodyText());
    await visit("/wallet", T("wallet-list"));
    eq(await page.getAttribute(`${T("wallet-row")}[data-id="${id}"]`, "data-view"), "done", "清單狀態");
    texts.push(await bodyText());
    assert(texts.every((t) => !t.includes("已出貨") && !t.includes("寄送中")), "任何畫面都沒有「已出貨」");
    const d = await rdbDump(page);
    const rec = d.redemptions.find((r) => r.id === id);
    assert(!Object.keys(rec).some((k) => /address|phone|recipient|email|tel/i.test(k)), "票券沒有收件個資欄位");
    await visit("/rewards/demo-souvenir-keychain", T("screen-reward-detail"));
    await page.waitForSelector(`${T("redeem-btn")}:disabled`);
    eq((await page.textContent(T("redeem-btn"))).trim(), "已達個人兌換上限", "每人限 1");
    await shot(page, "r10-wallet-states");
  }, page);

  await test("跨日：換日後任務重置；昨天完成沒領的任務仍可領（只能領一次）", async () => {
    await setNow(page, "2026-11-16T09:00:00+08:00");
    await page.reload();
    await visit("/quests", T("quest-list"));
    for (const st of await page.locator(`${T("quest-list")} ${T("quest")}`).evaluateAll((els) => els.map((e) => [e.dataset.day, e.dataset.state])))
      eq(st, ["2026-11-16", "progress"], "今天的任務全部重置為進行中");
    await page.waitForSelector(T("yesterday-list"));
    eq(await page.getAttribute(quest("places-2", "2026-11-15"), "data-state"), "claimable", "昨天的「走出舒適圈」");
    eq((await page.textContent(T("quest-badge"))).trim(), "1", "徽章");
    const before = await balance();
    await page.click(`${quest("places-2", "2026-11-15")} ${T("quest-claim")}`);
    await page.waitForSelector(T("yesterday-list"), { state: "detached" }).catch(() => {});
    eq(await balance(), before + 25, "領到 25 點");
    await shot(page, "r11-next-day");
    const d = await rdbDump(page);
    eq(d.ledger.filter((e) => e.idem === "quest:2026-11-15:places-2").length, 1, "只入帳一次");
  }, page);

  await test("超過領取期限：再隔天不再顯示昨天的任務；調回時鐘不能讓它們重新開放", async () => {
    await setNow(page, "2026-11-18T09:00:00+08:00");
    await page.reload();
    await visit("/quests", T("quest-list"));
    assert((await page.locator(T("yesterday-list")).count()) === 0, "沒有昨天區塊");
    const ledgerBefore = (await rdbDump(page)).ledger.length;
    await setNow(page, "2026-11-15T09:00:00+08:00"); // 使用者把裝置時間調回
    await page.reload();
    await visit("/quests", T("quest-list"));
    await page.waitForSelector(T("clock-warn"));
    assert((await page.textContent(T("reset-line"))).includes("2026/11/18"), "仍以有效時間（11/18）為準");
    for (const day of await page.locator(T("quest")).evaluateAll((els) => els.map((e) => e.dataset.day))) eq(day, "2026-11-18", "任務日期");
    eq(await page.locator(`${T("quest")}[data-state="claimable"]`).count(), 0, "沒有重新開放可領的任務");
    eq((await rdbDump(page)).ledger.length, ledgerBefore, "沒有新增任何點數");
    await shot(page, "r12-clock-rollback");
  }, page);

  await test("票券過期：超過效期顯示「已過期」且無法使用；調回時間也不會復活", async () => {
    await setNow(page, "2026-12-20T09:00:00+08:00");
    await page.reload();
    await visit("/wallet", T("wallet-list"));
    eq(await page.locator(`${T("wallet-row")}[data-view="expired"]`).count(), 1, "未使用的飲品券已過期");
    eq(await page.locator(`${T("wallet-row")}[data-view="used"]`).count(), 1, "已使用的優惠券不變");
    eq(await page.locator(`${T("wallet-row")}[data-view="done"]`).count(), 1, "已完成的紀念品不變");
    await page.click(`${T("wallet-row")}[data-view="expired"]`);
    await page.waitForSelector(T("screen-voucher"));
    eq((await page.textContent(T("voucher-status"))).trim(), "已過期", "票券頁狀態");
    assert((await page.locator(T("cancel-redeem")).count()) === 0, "過期不可退點");
    const id = await page.getAttribute(T("screen-voucher"), "data-id");
    eq(await page.locator(T("to-merchant")).count(), 0, "過期票券不提供前往核銷台的按鈕");
    const code = (await page.textContent(T("voucher-code"))).trim();
    await visit(`/merchant?code=${encodeURIComponent(code)}`, T("merchant-record")); // 直接輸入代碼：店家端必須自己擋下過期票券
    await page.selectOption(T("merchant-select"), "m-moon");
    await page.fill(T("merchant-pin"), "2222");
    await page.click(T("merchant-use"));
    await page.waitForSelector(`${T("merchant-result")}:has-text("已過期")`);
    await setNow(page, "2026-11-15T09:00:00+08:00");
    await page.reload();
    await visit("/wallet", T("wallet-list"));
    eq(await page.getAttribute(`${T("wallet-row")}[data-id="${id}"]`, "data-view"), "expired", "調回時間後仍是過期");
  }, page);

  await test("獎勵系統故障時：收藏流程照常存檔、任務頁顯示錯誤並可重試", async () => {
    await page.evaluate(() => localStorage.setItem("__e2e_rdb_fail", "1"));
    await page.reload();
    await visit("/quests", T("rewards-error"));
    assert((await page.textContent(T("rewards-error"))).includes("無法讀取"), "錯誤訊息");
    assert((await page.textContent(T("rewards-error"))).includes("不受影響"), "說明收藏功能不受影響");
    await visit("/collection", T("screen-collection"));
    const before = await page.locator(T("wall-item")).count();
    eq(before, 3, "圖鑑照常顯示（3 道）");
    await visit("/map", T("screen-map"));
    await addFood(FOOD3, "炸雞排");
    await toastWith("收藏已儲存，但任務與獎勵暫時無法更新");
    await visit("/collection", T("screen-collection"));
    eq(await page.locator(T("wall-item")).count(), 4, "收藏確實存進圖鑑");
    assert((await dbDump(page)).some((f) => f.name === "炸雞排"), "食物資料庫有這筆");
    await visit("/quests", T("rewards-error"));
    await page.evaluate(() => localStorage.removeItem("__e2e_rdb_fail"));
    await page.click(T("rewards-retry"));
    await page.waitForSelector(T("quest-list"));
  }, page);

  const snapshotState = async () => {
    await visit("/points", T("balance-card"));
    const bal = await balance();
    await visit("/wallet", T("wallet-list"));
    const rows = await page.locator(T("wallet-row")).evaluateAll((els) => els.map((e) => `${e.dataset.id}:${e.dataset.view}`).sort());
    await visit("/achievements", T("ach-list"));
    const ach = (await page.textContent(T("ach-summary"))).trim();
    return { bal, rows, ach };
  };

  await test("重新啟動（關閉瀏覽器再開）：點數、票券狀態、成就都還在；補上先前失敗的收藏紀錄", async () => {
    const before = await snapshotState();
    await ctx.close();
    ({ ctx, page } = await launch({ dir }));
    await ctx.addInitScript(TIME_SHIM);
    page.setDefaultTimeout(30_000);
    await page.goto(BASE);
    await page.waitForSelector(T("screen-map"));
    const after = await snapshotState();
    eq(after.bal, before.bal, "點數");
    eq(after.rows, before.rows, "票券狀態");
    eq(after.ach, before.ach, "成就");
    const d = await rdbDump(page);
    assert(d.events.some((e) => e.legacy), "啟動時補登了先前沒記到的「炸雞排」");
    eq(d.events.length, 4, "4 筆食物都有事件");
    eq(d.ledger.at(-1).balanceAfter, d.ledger.reduce((n, e) => n + e.amount, 0), "帳本一致");
  }, page);

  await test("升級遷移：只有食物資料、沒有獎勵資料庫 → 啟動後回填既有收藏、成就只發一次、食物不變", async () => {
    const foodsBefore = await dbDump(page);
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          const r = indexedDB.deleteDatabase("food-dex-rewards");
          r.onsuccess = r.onerror = r.onblocked = () => resolve(0);
        }),
    );
    await page.reload(); // 停留在上一個測試的 /achievements，所以用提示訊息判斷開機補登完成
    await toastWith("已把既有的 4 筆收藏計入成就");
    const d = await rdbDump(page);
    eq(d.events.length, 4, "回填 4 筆事件");
    assert(d.events.every((e) => e.legacy), "全部標記為回填");
    eq(d.events.filter((e) => e.valid).length, 3, "重複照片那筆仍然無效");
    // 只自動發「成就」；任務獎勵必須由使用者按「領取」才入帳（今天的 4 個任務因為回填的收藏而變成可領取）
    eq(d.ledger.map((e) => e.idem), ["ach:first-collect"], "成就只發一次，任務獎勵不會自動入帳");
    await visit("/quests", T("quest-list"));
    eq(await page.locator(`${T("quest")}[data-state="claimable"]`).count(), 4, "今天的任務因既有收藏而可領取（需手動領取）");
    await page.reload();
    await visit("/map", T("screen-map"));
    await page.waitForTimeout(1500);
    eq((await rdbDump(page)).ledger.length, 1, "再次啟動不會重複發放");
    const foodsAfter = await dbDump(page);
    eq(foodsAfter.map((f) => [f.id, f.name, f.cutoutSize, f.originalSize]), foodsBefore.map((f) => [f.id, f.name, f.cutoutSize, f.originalSize]), "食物資料完全沒變");
    await visit("/collection", T("screen-collection"));
    eq(await page.locator(T("wall-item")).count(), 4, "圖鑑牆照常");
  }, page);

  await ctx.close();
}

// ===================================================================
// 群組 6：圖鑑相簿（翻頁、版面、絲帶、星星、滑動）
// ===================================================================
// 為了快，直接把食物資料寫進 IndexedDB（等同「既有收藏」），不走 12 秒一筆的新增流程；
// 新增流程本身已由 core 群組測過。
async function seedFoods(page, specs) {
  await page.evaluate(async (specs) => {
    const png = (i, w, h) =>
      new Promise((res) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const g = c.getContext("2d");
        const k = w / 240;
        g.fillStyle = `hsl(${(i * 47) % 360} 65% 55%)`;
        g.beginPath();
        if (i % 3 === 0) g.ellipse(w * 0.5, h * 0.525, w * 0.375, h * 0.35, 0, 0, Math.PI * 2);
        else if (i % 3 === 1) g.roundRect(w / 6, h * 0.15, (w * 2) / 3, h * 0.7, 36 * k);
        else {
          g.moveTo(w * 0.5, h * 0.1);
          g.lineTo(w * 0.896, h * 0.875);
          g.lineTo(w * 0.104, h * 0.875);
          g.closePath();
        }
        g.fill();
        g.fillStyle = "#fff";
        g.beginPath();
        g.arc(w * 0.396, h * 0.475, 10 * k, 0, 7);
        g.arc(w * 0.604, h * 0.475, 10 * k, 0, 7);
        g.fill();
        c.toBlob(res, "image/png");
      });
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("food-dex");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const base = Date.now() - 1_000_000;
    const recs = [];
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      const w = sp.w ?? 240;
      const h = sp.h ?? 200;
      const b = await png(i, w, h);
      recs.push({
        id: crypto.randomUUID(),
        name: sp.name,
        category: sp.category,
        tags: [],
        note: "",
        cutout: b,
        cutoutW: w,
        cutoutH: h,
        original: b,
        location: { lat: 25.03 + i * 0.01, lng: 121.56 + i * 0.01, accuracy: 20, source: "gps", at: base + i * 1000 },
        coverage: 0.4,
        ...(sp.taste ? { taste: sp.taste } : {}),
        createdAt: base + i * 1000,
        updatedAt: base + i * 1000,
      });
    }
    await new Promise((resolve, reject) => {
      const tx = db.transaction("foods", "readwrite");
      recs.forEach((r) => tx.objectStore("foods").put(r));
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, specs);
}

async function groupAlbum() {
  currentGroup = "album";
  console.log("\n[album] 圖鑑相簿");
  const dir = fs.mkdtempSync(path.join(TMP, "prof-album-"));
  const { ctx, page } = await launch({ dir });
  page.setDefaultTimeout(30_000);
  await page.goto(BASE);
  await page.waitForSelector(T("screen-map"));

  const LONG = "超級無敵好吃的招牌紅燒牛肉麵加蛋加辣加酸菜加滷味拼盤";
  const specs = [
    { name: "紅燒牛肉麵", category: "staple" },
    { name: "鹽酥雞", category: "snack" },
    { name: "草莓蛋糕", category: "dessert" },
    { name: "珍珠奶茶", category: "drink" },
    { name: "芒果", category: "fruit" },
    { name: LONG, category: "veggie" }, // 長名稱：絲帶不可超出格子
    { name: "烤魚", category: "meat" }, // 第 7 筆
    { name: "神秘小點", category: "other", taste: "bad" }, // 第 8 筆；已評價（舊資料升級後也能顯示）
  ];
  assert(LONG.length <= 40, "長名稱需符合 40 字上限");
  await seedFoods(page, specs);
  await page.reload();
  await visitAlbum();

  async function visitAlbum() {
    await goHash(page, "/collection");
    await page.waitForSelector(T("album"));
    await imagesLoaded(page, `${T("wall")} img`);
  }

  await test("預設「手帳」排序：依收藏時間由舊到新（塗鴉固定在頁上）；切到「最新」後新→舊", async () => {
    eq(await page.getAttribute(T("album"), "data-sort"), "diary", "預設手帳");
    eq((await page.locator(T("wall-name")).allTextContents()).slice(0, 2), ["紅燒牛肉麵", "鹽酥雞"], "手帳：最早的在第 1 頁最前面");
    await page.click(T("sort-new"));
    eq(await page.getAttribute(T("album"), "data-sort"), "new", "切到最新");
    await imagesLoaded(page, `${T("wall")} img`);
  }, page);
  const indicator = async () => {
    const el = page.locator(T("album-page-indicator"));
    return [Number(await el.getAttribute("data-page")), Number(await el.getAttribute("data-pages"))];
  };
  const names = () => page.locator(T("wall-name")).allTextContents();

  await test("相簿：每頁 2×3 共 6 格、第 1／2 頁、上一頁停用；計數是總數 8", async () => {
    eq((await page.textContent(T("wall-count"))).trim(), "8 道", "總數");
    eq(await indicator(), [1, 2], "頁碼");
    eq(await page.locator(T("wall-item")).count(), 6, "第 1 頁有 6 筆");
    assert(await page.locator(T("album-prev")).isDisabled(), "第 1 頁上一頁停用");
    assert(await page.locator(T("album-next")).isEnabled(), "下一頁可按");
    const boxes = await page.locator(T("wall-item")).evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.x), Math.round(r.y)]));
    eq(new Set(boxes.map((b) => b[0])).size, 2, "2 欄");
    eq(new Set(boxes.map((b) => b[1])).size, 3, "3 列");
    assert((await page.textContent(T("album-legend"))).includes("好吃＝1 星") && (await page.textContent(T("album-legend"))).includes("不好吃＝4 星"), "圖例說明星星規則");
    await shot(page, "a01-album-page1");
  }, page);

  await test("版面：絲帶不超出格子（含 40 字長名稱）、依類別上色且各類別顏色不同、名稱完整保留", async () => {
    const info = await page.locator(T("wall-item")).evaluateAll((items) =>
      items.map((it) => {
        const cell = it.getBoundingClientRect();
        const rb = it.querySelector("[data-testid=wall-ribbon]");
        const r = rb.getBoundingClientRect();
        const nm = it.querySelector("[data-testid=wall-name]");
        return { left: r.left >= cell.left - 4, right: r.right <= cell.right + 4, bg: getComputedStyle(rb).backgroundColor, text: nm.textContent, title: rb.title };
      }),
    );
    for (const i of info) assert(i.left && i.right, `絲帶超出格子：${i.text}`);
    eq(new Set(info.map((i) => i.bg)).size, 6, "6 個不同類別 → 6 種顏色");
    assert(info.some((i) => i.text === LONG && i.title === LONG), "長名稱完整保留在文字與 title");
    eq((await names())[0], "神秘小點", "預設新→舊");
  }, page);

  await test("翻頁：下一頁只剩 2 筆、空位不顯示；下一頁停用；上一頁回到第 1 頁", async () => {
    await page.click(T("album-next"));
    eq(await indicator(), [2, 2], "頁碼");
    eq(await page.locator(T("wall-item")).count(), 2, "第 2 頁 2 筆");
    eq(await page.locator(".album-cell.empty").evaluateAll((els) => els.map((e) => getComputedStyle(e).visibility)), ["hidden", "hidden", "hidden", "hidden"], "4 個空位都不可見");
    assert(await page.locator(T("album-next")).isDisabled(), "最後一頁下一頁停用");
    await shot(page, "a02-album-page2");
    await page.click(T("album-prev"));
    eq(await indicator(), [1, 2], "回第 1 頁");
  }, page);

  await test("滑動翻頁：向左滑到下一頁、向右滑回上一頁；滑動不會誤開詳情", async () => {
    const box = await page.locator(".album-page").boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width - 30, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 40, y, { steps: 8 });
    await page.mouse.up();
    eq(await indicator(), [2, 2], "向左滑 → 第 2 頁");
    assert((await page.evaluate(() => location.hash)).includes("collection"), "沒有被當成點擊而開啟詳情");
    await page.mouse.move(box.x + 40, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 30, y, { steps: 8 });
    await page.mouse.up();
    eq(await indicator(), [1, 2], "向右滑 → 第 1 頁");
    assert((await page.evaluate(() => location.hash)).includes("collection"), "沒有誤開詳情");
    // 短距離輕點仍是點擊
    await page.locator(T("wall-item")).first().click();
    await page.waitForSelector(T("screen-detail"));
    await page.click(T("detail-back"));
    await page.waitForSelector(T("album"));
  }, page);

  await test("從詳情頁返回：回到原本那一頁與排序", async () => {
    await page.click(T("album-next"));
    await page.locator(T("wall-item")).first().click();
    await page.waitForSelector(T("screen-detail"));
    await page.click(T("detail-back"));
    await page.waitForSelector(T("album"));
    eq(await indicator(), [2, 2], "仍在第 2 頁");
    await page.click(T("album-prev"));
  }, page);

  await test("排序：改成名稱會回到第 1 頁且順序改變", async () => {
    await page.click(T("album-next"));
    await page.click(T("sort-name"));
    eq(await indicator(), [1, 2], "換排序回第 1 頁");
    const nm = await names();
    const sorted = [...specs.map((x) => x.name)].sort((a, b) => a.localeCompare(b, "zh-Hant")).slice(0, 6);
    eq(nm, sorted, "依名稱排序的前 6 筆");
    await page.click(T("sort-new"));
    eq((await names())[0], "神秘小點", "切回最新");
  }, page);

  await test("星星：已評價的舊資料正確顯示；其餘為灰色空星（尚未評價）", async () => {
    const stars = await page.locator(`${T("wall-item")}`).evaluateAll((items) => items.map((it) => [it.querySelector("[data-testid=wall-name]").textContent, Number(it.querySelector("[data-testid=wall-stars]").dataset.stars)]));
    eq(stars[0], ["神秘小點", 4], "不好吃 = 4 星");
    for (const [n, c] of stars.slice(1)) eq(c, 0, `${n} 尚未評價`);
    eq(await page.locator(T("wall-item")).first().locator(".star").count(), 4, "固定 4 格");
  }, page);

  await test("詳情頁設定好不好吃 → 圖鑑星星同步（好吃 1 星、不好吃 4 星、再點一次取消）；資料庫有存", async () => {
    const id = (await dbDump(page)).find((f) => f.name === "烤魚").id;
    await goHash(page, `/food/${id}`);
    await page.waitForSelector(T("screen-detail"));
    eq((await page.textContent(T("taste-label"))).trim(), "好不好吃：尚未評價", "初始");
    await page.click(T("taste-good"));
    await page.waitForSelector(`${T("taste-good")}[aria-pressed="true"]`);
    eq((await dbDump(page)).find((f) => f.id === id).taste, "good", "資料庫：good");
    await shot(page, "a03-detail-taste");
    // 預設「最新」排序下，「烤魚」是第 2 新，在第 1 頁
    const stars = async () => {
      await goHash(page, "/collection");
      await page.waitForSelector(T("album"));
      return Number(await page.locator(`${T("wall-item")}[data-id="${id}"] ${T("wall-stars")}`).getAttribute("data-stars"));
    };
    eq(await stars(), 1, "好吃 → 1 星");
    await goHash(page, `/food/${id}`);
    await page.waitForSelector(T("screen-detail"));
    await page.click(T("taste-bad"));
    await page.waitForSelector(`${T("taste-bad")}[aria-pressed="true"]`);
    eq(await stars(), 4, "不好吃 → 4 星");
    await goHash(page, `/food/${id}`);
    await page.waitForSelector(T("screen-detail"));
    await page.click(T("taste-bad")); // 再點一次取消
    await page.waitForSelector(`${T("taste-bad")}[aria-pressed="false"]`);
    eq((await page.textContent(T("taste-label"))).trim(), "好不好吃：尚未評價", "取消後");
    eq((await dbDump(page)).find((f) => f.id === id).taste, null, "資料庫：已清除");
    eq(await stars(), 0, "取消 → 灰色空星");
    await shot(page, "a04-album-after-taste");
  }, page);

  await test("刪除第 2 頁的項目：頁數隨之減少，不會停在不存在的頁", async () => {
    await goHash(page, "/collection");
    await page.waitForSelector(T("album"));
    if ((await indicator())[0] === 1) await page.click(T("album-next"));
    eq(await indicator(), [2, 2], "先到第 2 頁");
    for (let k = 0; k < 2; k++) {
      await page.locator(T("wall-item")).first().click();
      await page.waitForSelector(T("screen-detail"));
      await page.click(T("detail-delete"));
      await page.click(T("confirm-ok"));
      await page.waitForSelector(T("album"));
    }
    eq((await page.textContent(T("wall-count"))).trim(), "6 道", "剩 6 道");
    eq(await indicator(), [1, 1], "只剩 1 頁");
    eq(await page.locator(T("wall-item")).count(), 6, "第 1 頁 6 筆");
    assert(await page.locator(T("album-next")).isDisabled() && (await page.locator(T("album-prev")).isDisabled()), "兩個翻頁鈕都停用");
  }, page);

  await ctx.close();
}

// ===================================================================
// 群組 7：版面（真實尺寸去背圖不得撐破容器；不同手機可視高度下翻頁鈕要看得到）
// ===================================================================
// 回歸測試：之前的 e2e 只用 240x200 的小圖，圖片 max-height:100% 在 grid 容器裡不生效的問題測不出來；
// 實機（去背圖長邊可達 768 px）就破版。這裡刻意用「比容器大很多」的圖。
async function groupLayout() {
  currentGroup = "layout";
  console.log("\n[layout] 版面（大尺寸去背圖、不同可視高度）");
  const dir = fs.mkdtempSync(path.join(TMP, "prof-layout-"));
  const { ctx, page } = await launch({ dir });
  page.setDefaultTimeout(30_000);
  await page.goto(BASE);
  await page.waitForSelector(T("screen-map"));
  // 由新到舊：seed 的順序是舊→新，所以最後一筆（小圖）在最前面
  const specs = [
    { name: "高瓶身", category: "drink", w: 600, h: 820, taste: "good" }, // 像牛奶盒：又高又大
    { name: "寬盤子", category: "staple", w: 800, h: 480 },
    { name: "超大圖", category: "snack", w: 768, h: 768 },
    { name: "小圖", category: "dessert", w: 120, h: 90 }, // 比容器小：不得被拉大變形
  ];
  await seedFoods(page, specs);
  await page.reload();

  const heights = [844, 740, 690, 640];
  for (const H of heights) {
    await test(`圖鑑（可視高度 ${H}px）：每張圖都在自己的格子內、絲帶與星星不跑出格子、翻頁鈕與說明不被導覽列蓋住`, async () => {
      await page.setViewportSize({ width: 390, height: H });
      await goHash(page, "/collection");
      await page.waitForSelector(T("album"));
      await imagesLoaded(page, `${T("wall")} img`);
      await page.waitForTimeout(300);
      const info = await page.evaluate(() => {
        const f = (r) => ({ x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom });
        const cells = [...document.querySelectorAll(".album-cell:not(.empty)")].map((li) => ({
          cell: f(li.getBoundingClientRect()),
          img: f(li.querySelector("img").getBoundingClientRect()),
          ribbon: f(li.querySelector(".ribbon").getBoundingClientRect()),
          stars: f(li.querySelector(".stars").getBoundingClientRect()),
          nat: [li.querySelector("img").naturalWidth, li.querySelector("img").naturalHeight],
        }));
        return {
          cells,
          pager: f(document.querySelector(".album-pager").getBoundingClientRect()),
          legend: f(document.querySelector("[data-testid=album-legend]").getBoundingClientRect()),
          nav: f(document.querySelector(".bottom-nav").getBoundingClientRect()),
        };
      });
      // 絲帶刻意歪 2.5°，外框會多出 1～2px，所以對絲帶放寬到 3px；其餘 1px
      const within = (a, b, tol = 1) => a.x >= b.x - tol && a.y >= b.y - tol && a.r <= b.r + tol && a.b <= b.b + tol;
      eq(info.cells.length, 4, "4 格");
      info.cells.forEach((c, i) => {
        assert(within(c.img, c.cell), `第 ${i + 1} 格圖片超出格子：${JSON.stringify({ img: c.img, cell: c.cell })}`);
        assert(within(c.ribbon, c.cell, 3), `第 ${i + 1} 格絲帶超出格子：${JSON.stringify({ ribbon: c.ribbon, cell: c.cell })}`);
        assert(within(c.stars, c.cell), `第 ${i + 1} 格星星超出格子`);
        assert(c.img.b <= c.stars.y + 8 && c.img.b <= c.ribbon.y + 12, `第 ${i + 1} 格圖片不得蓋住星星與絲帶（圖底 ${c.img.b.toFixed(0)}、星星頂 ${c.stars.y.toFixed(0)}）`);
      });
      assert(info.legend.b <= info.nav.y, `說明文字被導覽列蓋住（說明底 ${info.legend.b.toFixed(0)} ＞ 導覽頂 ${info.nav.y.toFixed(0)}）`);
      assert(info.pager.b <= info.nav.y, "翻頁鈕被導覽列蓋住");
      if (H === 844) await shot(page, "l01-album-844");
      if (H === 690) await shot(page, "l02-album-690");
    }, page);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  const rows = await dbDump(page);
  for (const sp of specs) {
    const id = rows.find((r) => r.name === sp.name).id;
    await test(`詳情頁：「${sp.name}」（${sp.w}×${sp.h}）主圖在容器內，且不蓋住下方欄位`, async () => {
      await goHash(page, `/food/${id}`);
      await page.waitForSelector(T("screen-detail"));
      await imagesLoaded(page, ".detail-stage img");
      const fit = await boxInside(page, ".detail-stage img", ".detail-stage");
      assert(fit.ok, `主圖超出容器：${JSON.stringify(fit)}`);
      const below = await page.evaluate(
        () => document.querySelector("[data-testid=detail-name]").getBoundingClientRect().top - document.querySelector(".detail-stage").getBoundingClientRect().bottom,
      );
      assert(below >= 0, `名稱欄被主圖區蓋住（間距 ${below}）`);
      await shot(page, `l03-detail-${sp.w}x${sp.h}`);
    }, page);
  }

  await ctx.close();
}


// ===================================================================
// 群組 8：Yum Catch 交友（示範版：免註冊身分、示範朋友、朋友地圖、留言、塗鴉、邀請連結）
// ===================================================================
async function socialDump(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const r = indexedDB.open("yum-catch-social");
        r.onerror = () => reject(r.error);
        r.onsuccess = () => {
          const db = r.result;
          const names = ["kv", "friends", "ffoods", "comments", "decor", "votes", "fvotes", "recs"].filter((n) => db.objectStoreNames.contains(n));
          const out = {};
          const tx = db.transaction(names);
          names.forEach((n) => {
            const q = tx.objectStore(n).getAll();
            q.onsuccess = () => (out[n] = q.result);
          });
          tx.oncomplete = () => {
            db.close();
            const me = out.kv.find((x) => x.k === "me")?.v ?? null;
            resolve({
              me: me && { id: me.id, name: me.name, handle: me.handle, hasPhoto: !!me.photo },
              friends: out.friends.map((f) => ({ id: f.id, name: f.name, source: f.source })),
              foods: out.ffoods.length,
              comments: out.comments.map((c) => ({ id: c.id, ownerId: c.ownerId, foodId: c.foodId, authorId: c.authorId, text: c.text })),
              decor: out.decor.map((d) => ({ id: d.id, surface: d.surface, ownerId: d.ownerId, authorId: d.authorId, kind: d.kind, data: d.data })),
              votes: (out.votes ?? []).map((v) => ({ monthKey: v.monthKey, foodId: v.foodId, name: v.name, thumbType: v.thumb ? v.thumb.type : null, thumbSize: v.thumb ? v.thumb.size : 0, changes: v.changes })),
              fvotes: (out.fvotes ?? []).map((v) => ({ ownerId: v.ownerId, monthKey: v.monthKey, foodId: v.foodId })),
              recs: (out.recs ?? []).map((r) => ({ fromId: r.fromId, toId: r.toId, monthKey: r.monthKey, name: r.name, message: r.message })),
            });
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
}

async function draw(page, sel, pts) {
  const box = await page.locator(sel).boundingBox();
  await page.mouse.move(box.x + pts[0][0] * box.width, box.y + pts[0][1] * box.height);
  await page.mouse.down();
  for (const [x, y] of pts.slice(1)) await page.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 3 });
  await page.mouse.up();
}
const wave = (x0, x1, y) => Array.from({ length: 12 }, (_, i) => [x0 + ((x1 - x0) * i) / 11, y + Math.sin(i) * 0.02]);

async function groupSocial() {
  currentGroup = "social";
  console.log("\n[social] Yum Catch 交友（示範版）");
  const dirA = fs.mkdtempSync(path.join(TMP, "prof-social-a-"));
  const { ctx, page } = await launch({ dir: dirA });
  page.setDefaultTimeout(30_000);
  await page.goto(BASE);
  await page.waitForSelector(T("screen-map"));
  await page.waitForSelector(T("friend-picker"));
  const TARO = "d0000000-0000-4000-8000-000000000001";
  const KEN = "d0000000-0000-4000-8000-000000000002";
  let me = null;

  await test("改名：網頁標題、加到主畫面的名稱都是 Yum Catch", async () => {
    eq(await page.title(), "Yum Catch", "document.title");
    const mf = await page.evaluate(async () => (await fetch("./manifest.webmanifest")).json());
    eq([mf.name, mf.short_name], ["Yum Catch", "Yum Catch"], "manifest");
    eq(await page.getAttribute('meta[name="apple-mobile-web-app-title"]', "content"), "Yum Catch", "iOS 主畫面名稱");
  }, page);

  await test("第一次開啟：免註冊自動產生身分、自動加入 4 位示範朋友（12 道收藏）；地圖預設顯示我的美食", async () => {
    const d = await socialDump(page);
    assert(d.me && /^yc-[a-z2-9]{6}$/.test(d.me.handle), `身分：${JSON.stringify(d.me)}`);
    eq(d.friends.map((f) => f.source), ["demo", "demo", "demo", "demo"], "示範朋友");
    eq(d.foods, 12, "示範收藏");
    eq(await page.getAttribute(T("screen-map"), "data-view"), "me", "預設看我的");
    eq((await page.textContent(T("friend-picker-label"))).trim(), "我的美食", "選單文字");
    assert(await page.locator(T("me-btn")).isVisible(), "右上角頭像");
    me = d.me;
    await shot(page, "s01-map-me");
  }, page);

  await test("朋友選單：列出我、所有朋友、每位朋友（標示「示範」）；選所有朋友 → 12 個帶頭像的圖釘；選一位 → 只剩他的 3 個", async () => {
    await page.click(T("friend-picker"));
    await page.waitForSelector(T("friend-menu"));
    eq(await page.locator(T("pick-friend")).count(), 4, "4 位朋友");
    eq(await page.locator(`${T("friend-menu")} ${T("demo-badge")}`).count(), 4, "都標示範");
    await shot(page, "s02-picker");
    await page.click(T("pick-all"));
    await page.waitForFunction(() => document.querySelectorAll(".food-pin .pin-badge").length === 12);
    eq(await page.locator(".food-pin").count(), 12, "所有朋友 12 個圖釘");
    await shot(page, "s03-map-all");
    await page.click(T("friend-picker"));
    await page.click(`${T("pick-friend")}[data-id="${TARO}"]`);
    await page.waitForFunction(() => document.querySelectorAll(".food-pin").length === 3);
    eq((await page.textContent(T("friend-picker-label"))).trim(), "小芋圓", "選單文字換成朋友名字");
    eq(await page.locator(".food-pin .pin-badge").first().textContent(), "小", "圖釘上是朋友頭像字");
  }, page);

  let sheetFood = "";
  await test("點朋友的圖釘 → 收藏卡片（名稱、擁有者）；在旁邊留言 → 立即出現、存進資料庫、重新整理仍在", async () => {
    await page.locator('.food-pin[title="黑糖珍珠鮮奶"]').click();
    await page.waitForSelector(T("food-sheet"));
    eq((await page.textContent(T("food-sheet-name"))).trim(), "黑糖珍珠鮮奶", "名稱");
    assert((await page.textContent(T("food-sheet-owner"))).includes("小芋圓"), "擁有者");
    sheetFood = await page.getAttribute(T("food-sheet"), "data-id");
    const before = Number(await page.getAttribute(T("comments"), "data-count"));
    await page.fill(T("comment-input"), "  看起來好好喝！  ");
    await page.click(T("comment-send"));
    await page.waitForFunction((n) => Number(document.querySelector("[data-testid=comments]").dataset.count) === n, before + 1);
    eq((await page.locator(T("comment-text")).last().textContent()).trim(), "看起來好好喝！", "去頭尾空白");
    const d = await socialDump(page);
    assert(d.comments.some((c) => c.text === "看起來好好喝！" && c.authorId === me.id && c.ownerId === TARO && c.foodId === sheetFood), "資料庫有這則留言");
    await shot(page, "s04-sheet-comment");
    await page.reload();
    await page.waitForSelector(T("friend-picker"));
    eq(await page.getAttribute(T("screen-map"), "data-view"), "me", "重新整理後回到我的美食（選擇只存在記憶體）");
    await goHash(page, `/friend/${TARO}/${sheetFood}`);
    await page.waitForSelector(T("screen-friend-food"));
    assert((await page.locator(T("comment-text")).allTextContents()).includes("看起來好好喝！"), "重新整理後仍在");
  }, page);

  await test("留言規則：空白不能送出；只能刪自己的（別人在別人收藏上的留言沒有刪除鈕）；刪除後資料庫同步", async () => {
    await page.fill(T("comment-input"), "   ");
    assert(await page.locator(T("comment-send")).isDisabled(), "空白時送出鈕停用");
    const rows = await page.locator(T("comment")).evaluateAll((els) => els.map((e) => ({ author: e.dataset.author, del: !!e.querySelector("[data-testid=comment-delete]") })));
    for (const r of rows) eq(r.del, r.author === me.id, `作者 ${r.author} 的刪除鈕`);
    await page.locator(`${T("comment")}[data-author="${me.id}"] ${T("comment-delete")}`).click();
    await page.waitForFunction((id) => !document.querySelector(`[data-testid=comment][data-author="${id}"]`), me.id);
    eq((await socialDump(page)).comments.filter((c) => c.authorId === me.id).length, 0, "資料庫已刪除");
  }, page);

  await test("朋友的圖鑑：手帳排序、示範塗鴉與貼圖顯示在書頁上、留言數泡泡", async () => {
    await goHash(page, `/friend/${TARO}`);
    await page.waitForSelector(T("screen-friend"));
    await imagesLoaded(page, `${T("wall")} img`);
    eq(await page.getAttribute(T("album"), "data-sort"), "diary", "手帳");
    eq(await page.locator(T("wall-item")).count(), 3, "3 道");
    assert(Number(await page.getAttribute(T("album-decor"), "data-count")) >= 6, "有示範塗鴉");
    assert((await page.locator(`${T("album-decor")} ${T("decor-stroke")}`).count()) >= 4, "筆畫");
    assert((await page.locator(`${T("album-decor")} ${T("decor-sticker")}`).count()) >= 2, "貼圖");
    assert((await page.locator(T("cell-comments")).count()) >= 1, "留言數泡泡");
    await shot(page, "s05-friend-album");
  }, page);

  await test("在朋友的圖鑑塗鴉：畫一筆、貼貼圖並拖曳移動、復原；作者是我；朋友自己的塗鴉擦不掉；重新整理仍在", async () => {
    const surface = `album:${TARO}:0`;
    const mine = async () => (await socialDump(page)).decor.filter((d) => d.surface === surface && d.authorId === me.id);
    await page.click(T("album-doodle"));
    await page.waitForSelector(T("decor-toolbar"));
    eq(await page.getAttribute(T("album-decor"), "data-editing"), "1", "進入編輯");
    await page.click(`${T("pen-color")}[data-color="#1a6079"]`);
    await draw(page, T("album-decor"), wave(0.15, 0.6, 0.9));
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=album-decor] [data-testid=decor-stroke]').length > 0);
    let m = await mine();
    eq(m.length, 1, "存了一筆");
    eq([m[0].kind, m[0].data.color, m[0].data.tool], ["stroke", "#1a6079", "pen"], "顏色與筆種");
    assert(m[0].data.pts.every((v) => v >= 0 && v <= 1) && m[0].data.pts.length >= 6, "座標是 0～1 的相對值");
    // 貼圖
    await page.click(T("tool-sticker"));
    await page.waitForSelector(T("sticker-picker"));
    await page.click(`${T("picker-sticker")}[data-key="crown"]`);
    await page.waitForSelector(T("decor-selection"));
    m = await mine();
    const st = m.find((d) => d.kind === "sticker");
    eq([st.data.ref.key, st.data.x, st.data.y], ["crown", 0.5, 0.42], "貼在中間");
    await draw(page, T("album-decor"), [
      [0.5, 0.42],
      [0.4, 0.38],
      [0.3, 0.3],
    ]);
    await page.waitForFunction(
      async ({ id }) => {
        const r = indexedDB.open("yum-catch-social");
        const v = await new Promise((res) => (r.onsuccess = () => {
          const q = r.result.transaction("decor").objectStore("decor").get(id);
          q.onsuccess = () => { res(q.result); r.result.close(); };
        }));
        return v && v.data.x < 0.35 && v.data.y < 0.35;
      },
      { id: st.id },
    );
    await shot(page, "s06-doodle-edit");
    // 橡皮擦：朋友自己的筆畫擦不掉
    const before = (await socialDump(page)).decor.filter((d) => d.surface === surface && d.authorId === TARO).length;
    await page.click(T("tool-eraser"));
    await draw(page, T("album-decor"), wave(0.05, 0.95, 0.355)); // 示範的螢光筆底線位置
    await page.waitForTimeout(300);
    eq((await socialDump(page)).decor.filter((d) => d.surface === surface && d.authorId === TARO).length, before, "朋友的塗鴉沒被擦掉");
    // 復原：拿掉最後加的（貼圖）
    await page.click(T("decor-undo"));
    await page.waitForFunction(() => !document.querySelector('[data-testid=album-decor] [data-key="crown"]'));
    m = await mine();
    eq(m.map((d) => d.kind), ["stroke"], "復原後只剩筆畫");
    await page.click(T("decor-done"));
    eq(await page.getAttribute(T("album-decor"), "data-editing"), "0", "離開編輯");
    assert(!(await page.locator(T("decor-toolbar")).count()), "工具列收起");
    // 不在編輯時點格子仍可開詳情（塗鴉層不擋點擊）
    await page.locator(T("wall-item")).first().click();
    await page.waitForSelector(T("screen-friend-food"));
    await page.reload();
    await goHash(page, `/friend/${TARO}`);
    await page.waitForSelector(T("album-decor"));
    await page.waitForFunction((id) => [...document.querySelectorAll("[data-testid=album-decor] [data-testid=decor-stroke]")].some((e) => e.dataset.author === id), me.id);
  }, page);

  await test("我的收藏：詳情頁可以留言與塗鴉；「模擬朋友留言／貼貼圖」後，我可以刪掉朋友在我收藏與頁面上的東西", async () => {
    await seedFoods(page, [{ name: "我的牛肉麵", category: "staple" }]);
    await page.reload();
    await goHash(page, "/map");
    await page.waitForSelector(T("friend-picker"));
    const myFood = (await dbDump(page))[0];
    await goHash(page, `/food/${myFood.id}`);
    await page.waitForSelector(T("screen-detail"));
    await page.fill(T("comment-input"), "自己的筆記：湯很濃");
    await page.click(T("comment-send"));
    await page.waitForFunction(() => document.querySelector("[data-testid=comments]").dataset.count === "1");
    await page.click(T("food-doodle"));
    await page.waitForSelector(T("decor-toolbar"));
    await draw(page, T("food-decor"), wave(0.1, 0.5, 0.2));
    await page.waitForFunction(() => document.querySelectorAll("[data-testid=food-decor] [data-testid=decor-stroke]").length === 1);
    await page.click(T("decor-done"));
    // 模擬朋友互動
    await goHash(page, "/friends");
    await page.waitForSelector(T("screen-friends"));
    await page.click(`${T("social-demo-tools")} summary`);
    await page.click(T("demo-sim-comment"));
    await page.click(T("demo-sim-sticker"));
    await page.waitForTimeout(300);
    let d = await socialDump(page);
    const fc = d.comments.find((c) => c.ownerId === me.id && c.authorId !== me.id);
    assert(fc, "朋友在我收藏留言");
    const fs2 = d.decor.find((x) => x.surface === `album:${me.id}:0` && x.authorId !== me.id);
    assert(fs2, "朋友在我的圖鑑第 1 頁貼貼圖");
    // 我的圖鑑：朋友的貼圖看得到；留言數泡泡；可以用橡皮擦擦掉朋友貼在我頁面上的貼圖
    await goHash(page, "/collection");
    await page.waitForSelector(T("album-decor"));
    await page.waitForSelector(`${T("album-decor")} ${T("decor-sticker")}`);
    eq((await page.textContent(T("cell-comments"))).trim(), "2", "留言數 2");
    await page.click(T("album-doodle"));
    await page.waitForSelector(T("decor-toolbar"));
    assert((await page.textContent(T("decor-authors"))).includes("的塗鴉"), "提示這頁有朋友的塗鴉");
    await page.click(T("tool-eraser"));
    await draw(page, T("album-decor"), [
      [fs2.data.x, fs2.data.y],
      [fs2.data.x + 0.01, fs2.data.y + 0.01],
    ]);
    await page.waitForFunction(() => !document.querySelector("[data-testid=album-decor] [data-testid=decor-sticker]"));
    await page.click(T("decor-done"));
    d = await socialDump(page);
    assert(!d.decor.some((x) => x.id === fs2.id), "資料庫已刪除朋友的貼圖");
    // 刪掉朋友在我收藏上的留言
    await goHash(page, `/food/${myFood.id}`);
    await page.waitForSelector(T("comments"));
    await page.locator(`${T("comment")}[data-author="${fc.authorId}"] ${T("comment-delete")}`).click();
    await page.waitForFunction(() => document.querySelector("[data-testid=comments]").dataset.count === "1");
    await shot(page, "s07-my-detail");
  }, page);

  await test("手帳頁固定：新增一筆更新的收藏後，第 1 頁的第一格仍是最早的那筆，塗鴉也留在第 1 頁", async () => {
    await goHash(page, "/collection");
    await page.waitForSelector(T("album"));
    await page.click(T("album-doodle"));
    await draw(page, T("album-decor"), wave(0.1, 0.8, 0.75));
    await page.click(T("decor-done"));
    await seedFoods(page, [{ name: "較新的甜點", category: "dessert" }]);
    // seedFoods 的時間比剛才那筆早一點；手動把它改成「現在」
    await page.evaluate(
      () =>
        new Promise((res) => {
          const r = indexedDB.open("food-dex");
          r.onsuccess = () => {
            const tx = r.result.transaction("foods", "readwrite");
            const st = tx.objectStore("foods");
            st.getAll().onsuccess = (e) => {
              for (const f of e.target.result) if (f.name === "較新的甜點") st.put({ ...f, createdAt: Date.now(), updatedAt: Date.now() });
            };
            tx.oncomplete = () => {
              r.result.close();
              res();
            };
          };
        }),
    );
    await page.reload();
    await goHash(page, "/collection");
    await page.waitForSelector(T("album-decor"));
    eq((await page.locator(T("wall-name")).allTextContents())[0], "我的牛肉麵", "第一格仍是最早那筆");
    eq((await page.locator(T("wall-name")).allTextContents())[1], "較新的甜點", "新的加在後面");
    assert((await page.locator(`${T("album-decor")} ${T("decor-stroke")}`).count()) >= 1, "塗鴉還在第 1 頁");
  }, page);

  let link = "";
  await test("我的檔案：改名（空白被擋、有效名字存檔且重新整理仍在）、邀請連結與 QR Code", async () => {
    await page.click(T("nav-map"));
    await page.click(T("me-btn"));
    await page.waitForSelector(T("screen-profile"));
    await page.fill(T("profile-name"), "   ");
    await page.locator(T("profile-name")).blur();
    await page.waitForSelector(T("profile-name-error"));
    eq(await page.inputValue(T("profile-name")), me.name, "空白時還原");
    await page.fill(T("profile-name"), "  WAI 吃貨  ");
    await page.locator(T("profile-name")).blur();
    await page.waitForFunction(() => document.querySelector("[data-testid=profile-name]").value === "WAI 吃貨");
    link = (await page.textContent(T("invite-link"))).trim();
    assert(link.startsWith(BASE + "#/invite/"), `邀請連結格式：${link}`);
    await page.click(T("profile-qr-btn"));
    await page.waitForSelector(T("invite-qr"));
    assert((await page.locator(`${T("invite-qr")} path`).count()) >= 1, "QR 有模組");
    await shot(page, "s08-qr");
    await page.click(T("qr-close"));
    await page.reload();
    await page.waitForSelector(T("profile-name"));
    eq(await page.inputValue(T("profile-name")), "WAI 吃貨", "重新整理仍在");
    assert((await page.textContent(T("invite-link"))).includes("#/invite/"), "連結");
    link = (await page.textContent(T("invite-link"))).trim(); // 改名後連結會更新
    await shot(page, "s09-profile");
  }, page);

  await test("邀請連結（另一支裝置）：看到卡片 → 加為朋友 → 進到他的圖鑑（示範版說明看不到收藏）；再開一次顯示已是朋友", async () => {
    const dirB = fs.mkdtempSync(path.join(TMP, "prof-social-b-"));
    const B = await launch({ dir: dirB });
    try {
      const pb = B.page;
      await pb.goto(BASE);
      await pb.waitForSelector(T("friend-picker"));
      await pb.goto(link);
      await pb.waitForSelector(T("invite-overlay"));
      eq((await pb.textContent(T("invite-name"))).trim(), "WAI 吃貨", "卡片上的名字");
      await shot(pb, "s10-invite-card");
      await pb.click(T("invite-accept"));
      await pb.waitForSelector(T("screen-friend"));
      assert((await pb.textContent(T("screen-friend"))).includes("示範版"), "空狀態說明");
      const d = await socialDump(pb);
      assert(d.friends.some((f) => f.id === me.id && f.source === "invite" && f.name === "WAI 吃貨"), "朋友列表有 A");
      await pb.goto(link);
      await pb.waitForSelector(T("invite-exists"));
      await pb.click(T("invite-dismiss"));
      await pb.waitForSelector(T("screen-map"));
      // 地圖選單選他：提示要接上伺服器
      await pb.click(T("friend-picker"));
      await pb.click(`${T("pick-friend")}[data-id="${me.id}"]`);
      await pb.waitForSelector(T("friend-view-empty"));
      assert((await pb.textContent(T("friend-view-empty"))).includes("伺服器"), "說明看不到的原因");
      // 壞掉的連結
      await pb.goto(BASE + "#/invite/abc$def");
      await pb.waitForSelector(T("invite-error"));
      // 用貼上的方式加入同一個人：不會重複
      await goHash(pb, "/friends");
      await pb.waitForSelector(T("screen-friends"));
      await pb.fill(T("add-friend-input"), link);
      await pb.click(T("add-friend-submit"));
      await pb.waitForTimeout(300);
      eq((await socialDump(pb)).friends.filter((f) => f.id === me.id).length, 1, "沒有重複");
    } finally {
      await B.ctx.close();
    }
  }, page);

  await test("打開自己的邀請連結：提示這是自己的，不會把自己加成朋友", async () => {
    await page.goto(link);
    await page.waitForSelector(T("invite-self"));
    eq((await socialDump(page)).friends.some((f) => f.id === me.id), false, "沒有加自己");
    await page.click(T("invite-dismiss"));
  }, page);

  await test("移除朋友：他的收藏與圖釘消失、選單少一位；示範工具可以加回", async () => {
    await goHash(page, "/friends");
    await page.waitForSelector(T("friend-list"));
    await page.locator(`${T("friend-row")}[data-id="${KEN}"] ${T("friend-remove")}`).click();
    await page.click(T("confirm-ok"));
    await page.waitForFunction((id) => !document.querySelector(`[data-testid=friend-row][data-id="${id}"]`), KEN);
    let d = await socialDump(page);
    eq(d.friends.length, 3, "剩 3 位");
    eq(d.foods, 9, "他的 3 道收藏移除");
    assert(!d.comments.some((c) => c.authorId === KEN || c.ownerId === KEN), "他的留言移除");
    await goHash(page, "/map");
    await page.waitForSelector(T("friend-picker"));
    await page.click(T("friend-picker"));
    eq(await page.locator(T("pick-friend")).count(), 3, "選單 3 位");
    await page.click(T("pick-all"));
    await page.waitForFunction(() => document.querySelectorAll(".food-pin").length === 9);
    await goHash(page, "/friends");
    await page.waitForSelector(T("screen-friends"));
    await page.click(`${T("social-demo-tools")} summary`);
    await page.click(T("demo-restore"));
    await page.waitForFunction(() => document.querySelectorAll("[data-testid=friend-row]").length === 4);
    d = await socialDump(page);
    eq(d.foods, 12, "加回 12 道");
  }, page);

  await test("刪除我的收藏：它的留言與詳情頁塗鴉一起從資料庫移除", async () => {
    const myFood = (await dbDump(page)).find((f) => f.name === "我的牛肉麵");
    let d = await socialDump(page);
    assert(d.comments.some((c) => c.foodId === myFood.id) && d.decor.some((x) => x.surface === `food:${me.id}:${myFood.id}`), "刪除前有留言與塗鴉");
    await goHash(page, `/food/${myFood.id}`);
    await page.waitForSelector(T("detail-delete"));
    await page.click(T("detail-delete"));
    await page.click(T("confirm-ok"));
    await page.waitForSelector(T("album"));
    await page.waitForTimeout(300);
    d = await socialDump(page);
    assert(!d.comments.some((c) => c.foodId === myFood.id), "留言已刪");
    assert(!d.decor.some((x) => x.surface === `food:${me.id}:${myFood.id}`), "詳情頁塗鴉已刪");
  }, page);

  await ctx.close();
}


// ===================================================================
// 群組 9：每月美食票選與好友推薦（5.X）
// ===================================================================
async function groupMonthly() {
  currentGroup = "monthly";
  console.log("\n[monthly] 每月美食票選與好友推薦");
  const dir = fs.mkdtempSync(path.join(TMP, "prof-monthly-"));
  const { ctx, page } = await launch({ dir });
  await ctx.addInitScript(TIME_SHIM, Date.parse("2026-12-18T12:00:00+08:00"));
  page.setDefaultTimeout(30_000);
  await page.goto(BASE);
  await page.waitForSelector(T("friend-picker"));
  const voteLedger = async () => (await rdbDump(page)).ledger.filter((e) => e.reason === "vote").map((e) => [e.idem, e.amount]);
  const openMonthly = async () => {
    await goHash(page, "/monthly");
    await page.waitForSelector(T("month-panel"));
  };
  let picked = "";
  let other = "";

  await test("入口：圖鑑頁頂部有「本月票選」；沒有收藏時，票選頁提示先去拍；月份與截止時間用台北時間", async () => {
    await goHash(page, "/collection");
    await page.click(T("open-monthly"));
    await page.waitForSelector(T("screen-monthly"));
    await page.waitForSelector(T("month-empty"));
    eq(await page.getAttribute(T("month-panel"), "data-month"), "2026-12", "本月");
    assert((await page.textContent(T("month-window"))).includes("12/31 23:59"), "截止時間");
    assert((await page.textContent(T("month-window"))).includes("還有 13 天"), "剩餘天數");
  }, page);

  await test("候選只有當月收藏；選出最愛 → 本月最愛卡片、+30 點、紀錄存了縮圖快照", async () => {
    await setNow(page, "2026-11-20T12:00:00+08:00");
    await seedFoods(page, [{ name: "十一月的拉麵", category: "staple" }]);
    await setNow(page, "2026-12-18T12:00:00+08:00");
    await seedFoods(page, [
      { name: "紅燒牛肉麵", category: "staple" },
      { name: "芒果冰", category: "dessert" },
      { name: "鹽酥雞", category: "snack" },
    ]);
    await page.reload();
    await page.waitForSelector(T("vote-picker"));
    const names = await page.locator(`${T("vote-candidate")} .cand-name`).allTextContents();
    eq(names.sort(), ["紅燒牛肉麵", "芒果冰", "鹽酥雞"].sort(), "只有 12 月的 3 道");
    assert((await page.textContent(T("vote-reward-hint"))).includes("+30"), "點數提示");
    const cand = page.locator(T("vote-candidate")).filter({ hasText: "芒果冰" });
    picked = await cand.getAttribute("data-id");
    other = await page.locator(T("vote-candidate")).filter({ hasText: "鹽酥雞" }).getAttribute("data-id");
    assert(await page.locator(T("vote-submit")).isDisabled(), "還沒選時不能送出");
    await cand.click();
    await page.click(T("vote-submit"));
    await page.waitForSelector(T("fav-card"));
    eq((await page.textContent(T("fav-name"))).trim(), "芒果冰", "本月最愛");
    await page.waitForTimeout(200);
    eq(await voteLedger(), [["vote:2026-12", 30]], "點數入帳一次");
    const d = await socialDump(page);
    eq(d.votes.map((v) => [v.monthKey, v.name, v.thumbType, v.changes]), [["2026-12", "芒果冰", "image/png", 0]], "快照");
    assert(d.votes[0].thumbSize > 0, "縮圖不是空的");
    await shot(page, "m01-fav");
  }, page);

  await test("改選：卡片更新；點數不會重複給；選同一道不能送出", async () => {
    await page.click(T("vote-change"));
    await page.waitForSelector(T("vote-picker"));
    assert(await page.locator(T("vote-submit")).isDisabled(), "目前選的就是原本那道");
    await page.click(`${T("vote-candidate")}[data-id="${other}"]`);
    await page.click(T("vote-submit"));
    await page.waitForFunction(() => document.querySelector("[data-testid=fav-name]")?.textContent.trim() === "鹽酥雞");
    eq(await voteLedger(), [["vote:2026-12", 30]], "仍只有一筆");
    eq((await socialDump(page)).votes[0].changes, 1, "改選次數");
    await page.click(T("vote-change"));
    await page.click(`${T("vote-candidate")}[data-id="${picked}"]`);
    await page.click(T("vote-submit"));
    await page.waitForFunction(() => document.querySelector("[data-testid=fav-name]")?.textContent.trim() === "芒果冰");
  }, page);

  await test("本月最愛標記：圖鑑格子皇冠、詳情頁標籤、地圖圖釘皇冠", async () => {
    await goHash(page, "/collection");
    await page.waitForSelector(T("cell-crown"));
    eq(await page.locator(T("cell-crown")).count(), 1, "一個皇冠");
    const crownCell = page.locator(".album-cell").filter({ has: page.locator(T("cell-crown")) });
    eq((await crownCell.locator(T("wall-name")).textContent()).trim(), "芒果冰", "皇冠在芒果冰");
    eq((await page.textContent(T("open-monthly"))).trim(), "本月最愛", "按鈕文字");
    await goHash(page, `/food/${picked}`);
    await page.waitForSelector(T("food-fav-chip"));
    eq((await page.textContent(T("food-fav-chip"))).trim(), "本月最愛", "詳情頁標籤");
    await goHash(page, "/map");
    await page.waitForSelector(T("friend-picker"));
    await page.waitForSelector(".food-pin .pin-crown");
    eq(await page.locator(".food-pin .pin-crown").count(), 1, "我的地圖一個皇冠");
    eq(await page.locator(".food-pin:has(.pin-crown)").getAttribute("title"), "芒果冰", "皇冠圖釘");
  }, page);

  await test("分享：產生 1080×1350 的圖卡（不含位置資料）；LINE 連結帶上最愛與邀請連結", async () => {
    await openMonthly();
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click(T("fav-save-card"))]);
    const file = path.join(TMP, "card.png");
    await dl.saveAs(file);
    const buf = fs.readFileSync(file);
    eq(buf.subarray(1, 4).toString(), "PNG", "PNG 檔");
    eq([buf.readUInt32BE(16), buf.readUInt32BE(20)], [1080, 1350], "尺寸");
    const href = decodeURIComponent(await page.getAttribute(T("fav-line"), "href"));
    assert(href.startsWith("https://line.me/R/share?text="), "LINE 分享網址");
    assert(href.includes("「芒果冰」") && href.includes("#/invite/"), `內容：${href}`);
    await shot(page, "m02-share");
  }, page);

  await test("推薦給朋友：至少選一位、附言上限、送出後顯示「已推薦給」；資料庫一位一筆", async () => {
    await page.click(T("fav-recommend"));
    await page.waitForSelector(T("recommend-sheet"));
    assert(await page.locator(T("rec-send")).isDisabled(), "沒選朋友不能送");
    await page.locator(T("rec-friend")).nth(0).click();
    await page.locator(T("rec-friend")).nth(1).click();
    await page.fill(T("rec-message"), "字".repeat(101));
    assert(await page.locator(T("rec-send")).isDisabled(), "超過 100 字不能送");
    await page.fill(T("rec-message"), "  夏天必吃！  ");
    await shot(page, "m03-recommend");
    await page.click(T("rec-send"));
    await page.waitForSelector(T("fav-sent"));
    const d = await socialDump(page);
    const mine = d.recs.filter((r) => r.fromId === d.me.id && r.monthKey === "2026-12");
    eq(mine.length, 2, "兩位朋友各一筆");
    eq(mine.map((r) => r.message), ["夏天必吃！", "夏天必吃！"], "附言去空白");
  }, page);

  await test("朋友的本月最愛與朋友推薦給你：顯示示範朋友的資料，點進去是朋友收藏並標示本月最愛", async () => {
    await openMonthly();
    await page.waitForSelector(T("friend-favs"));
    eq(await page.locator(T("friend-fav")).count(), 4, "4 位示範朋友");
    eq(await page.locator(T("received-rec")).count(), 2, "2 則推薦");
    await page.locator(T("friend-fav")).first().click();
    await page.waitForSelector(T("screen-friend-food"));
    assert((await page.textContent(T("food-fav-chip"))).includes("本月最愛"), "朋友收藏頁標示");
    await page.click(T("friend-food-owner"));
    await page.waitForSelector(T("friend-fav-chip"));
    eq(await page.locator(T("cell-crown")).count(), 1, "朋友圖鑑也有皇冠");
  }, page);

  await test("刪除被選的美食：每月紀錄仍保留名稱與縮圖", async () => {
    await goHash(page, `/food/${picked}`);
    await page.waitForSelector(T("detail-delete"));
    await page.click(T("detail-delete"));
    await page.click(T("confirm-ok"));
    await page.waitForSelector(T("album"));
    await openMonthly();
    eq((await page.textContent(T("fav-name"))).trim(), "芒果冰", "卡片仍在");
    assert(await page.locator(`${T("fav-card")} img`).count(), "縮圖仍在");
    eq(await page.locator(T("history-item")).count(), 1, "紀錄 1 筆");
  }, page);

  await test("跨月：1/3 時 12 月已選過 → 鎖定不能改；1 月沒收藏時提示先拍", async () => {
    await setNow(page, "2027-01-03T09:00:00+08:00");
    await page.reload(); // 頁面開著時每 30 秒才更新一次時間；測試直接重新整理
    await openMonthly();
    eq(await page.getAttribute(T("month-panel"), "data-month"), "2027-01", "換成 1 月");
    await page.waitForSelector(T("month-empty"));
    assert(!(await page.locator(T("grace-banner")).count()), "12 月已投，不顯示補投");
    eq(await page.locator(`${T("history-item")} .pill`).first().textContent(), "已鎖定", "12 月鎖定");
    await page.click(T("history-item"));
    await page.waitForSelector(T("screen-month"));
    assert(!(await page.locator(T("vote-change")).count()), "沒有改選按鈕");
  }, page);

  await test("補投：2/2 時 1 月還沒選 → 顯示補投提示、可以補投並得到點數；之後不能改；2/8 起鎖定", async () => {
    await setNow(page, "2027-01-15T12:00:00+08:00");
    await seedFoods(page, [{ name: "一月的火鍋", category: "staple" }]);
    await setNow(page, "2027-02-02T09:00:00+08:00");
    await page.reload();
    await openMonthly();
    await page.waitForSelector(T("grace-banner"));
    assert((await page.textContent(T("grace-banner"))).includes("2/7 23:59"), "補投截止");
    await page.click(T("grace-banner"));
    await page.waitForSelector(T("vote-picker"));
    await page.click(T("vote-candidate"));
    await page.click(T("vote-submit"));
    await page.waitForSelector(T("fav-card"));
    assert(!(await page.locator(T("vote-change")).count()), "補投後不能改");
    eq((await voteLedger()).map((x) => x[0]).sort(), ["vote:2026-12", "vote:2027-01"], "1 月也給點數");
    await setNow(page, "2027-02-08T00:00:00+08:00");
    await page.reload();
    await page.waitForSelector(T("month-panel"));
    eq(await page.getAttribute(T("month-panel"), "data-state"), "locked", "2/8 起鎖定");
  }, page);

  await test("時鐘防護：把時鐘調回 1 月，票選頁仍是 2 月（已鎖定的月份不會重新開放）；點數帳目正確", async () => {
    await setNow(page, "2027-01-10T12:00:00+08:00");
    await openMonthly();
    eq(await page.getAttribute(T("month-panel"), "data-month"), "2027-02", "有效時間不倒退");
    const r = await rdbDump(page);
    const bal = r.ledger.reduce((n, e) => n + e.amount, 0);
    eq(r.ledger.filter((e) => e.reason === "vote").length, 2, "兩個月各一筆");
    eq([...r.ledger].sort((a, b) => b.seq - a.seq)[0].balanceAfter, bal, "餘額一致");
    eq(await page.locator(T("history-item")).count(), 2, "紀錄 2 筆");
    await shot(page, "m04-history");
  }, page);

  await ctx.close();
}


// 月底「本月最愛」卡片（地圖上彈出；左右滑動選；按下後用手機分享選單送出圖卡）
// 用替身記錄 navigator.share 的呼叫：檔案類型、大小，以及呼叫當下是否仍在使用者手勢內（瀏覽器規定）
const SHARE_STUB = () => {
  window.__shares = [];
  window.__noShare = false;
  navigator.canShare = (d) => !window.__noShare && !!(d && d.files && d.files.length);
  navigator.share = async (d) => {
    window.__shares.push({
      text: d.text,
      files: (d.files || []).map((f) => ({ name: f.name, type: f.type, size: f.size })),
      activation: navigator.userActivation ? navigator.userActivation.isActive : null,
    });
  };
};

async function groupMonthlyPrompt() {
  currentGroup = "monthly";
  console.log("\n[monthly] 月底「本月最愛」卡片");
  const dir = fs.mkdtempSync(path.join(TMP, "prof-mprompt-"));
  const { ctx, page } = await launch({ dir });
  await ctx.addInitScript(TIME_SHIM, Date.parse("2026-12-28T20:00:00+08:00"));
  await ctx.addInitScript(SHARE_STUB);
  page.setDefaultTimeout(30_000);
  const toMap = async () => {
    await page.reload();
    await goHash(page, "/map");
    await page.waitForSelector(T("friend-picker"));
    await page.waitForTimeout(1200); // 卡片判斷是非同步的，等它跑完
  };
  await page.goto(BASE);
  await page.waitForSelector(T("friend-picker"));

  await test("月底前（12/28）不跳；12/29 起（最後 3 天）還沒選就跳出卡片，可以左右滑動", async () => {
    await seedFoods(page, [
      { name: "紅燒牛肉麵", category: "staple" },
      { name: "芒果冰", category: "dessert" },
      { name: "鹽酥雞", category: "snack" },
    ]);
    await toMap();
    eq(await page.locator(T("monthly-prompt")).count(), 0, "12/28 不跳");
    await setNow(page, "2026-12-29T09:00:00+08:00");
    await toMap();
    await page.waitForSelector(T("monthly-prompt"));
    assert((await page.textContent(T("monthly-prompt"))).includes("只剩 3 天"), "剩餘天數");
    eq(await page.locator(T("mp-slide")).count(), 3, "3 道候選");
    eq(await page.getAttribute(T("mp-dots"), "data-index"), "0", "從第一道開始");
    await page.click(T("mp-next"));
    await page.waitForFunction(() => document.querySelector("[data-testid=mp-dots]").dataset.index === "1");
    // 手指滑動＝捲動 track：直接捲到最後一道
    await page.locator(T("mp-track")).evaluate((el) => el.scrollTo({ left: el.clientWidth * 2 }));
    await page.waitForFunction(() => document.querySelector("[data-testid=mp-dots]").dataset.index === "2");
    await shot(page, "mp01-pick");
  }, page);

  await test("按「這是我最喜歡的」：在按下當下打開分享選單送出圖卡（PNG），同時存成本月最愛並給點數", async () => {
    const id = await page.locator(T("mp-slide")).nth(2).getAttribute("data-id");
    const name = (await page.locator(`${T("mp-slide")}[data-id="${id}"] .mp-name`).textContent()).trim();
    await page.waitForTimeout(800); // 圖卡在停下 250 ms 後預先畫好
    await page.click(T("mp-choose"));
    await page.waitForSelector(`${T("monthly-prompt")}[data-step="done"]`);
    const shares = await page.evaluate(() => window.__shares);
    eq(shares.length, 1, "分享一次");
    eq(shares[0].files.map((f) => [f.name, f.type]), [["yum-catch-2026-12.png", "image/png"]], "分享的是圖片");
    assert(shares[0].files[0].size > 10_000, "圖片不是空的");
    eq(shares[0].activation, true, "在使用者按下的當下呼叫（否則手機會擋）");
    assert(shares[0].text.includes(`「${name}」`) && shares[0].text.includes("#/invite/"), "附上文字與邀請連結");
    eq((await page.textContent(T("mp-done-name"))).trim(), name, "完成畫面");
    await page.waitForSelector(T("mp-card-img"));
    const d = await socialDump(page);
    eq(d.votes.map((v) => [v.monthKey, v.name]), [["2026-12", name]], "存成本月最愛");
    eq((await rdbDump(page)).ledger.filter((e) => e.reason === "vote").map((e) => e.amount), [30], "+30 點");
    await shot(page, "mp02-done");
    await page.click(T("mp-finish"));
    await toMap();
    eq(await page.locator(T("monthly-prompt")).count(), 0, "選過就不再跳（同一天、隔天都一樣）");
    await setNow(page, "2026-12-31T09:00:00+08:00");
    await toMap();
    eq(await page.locator(T("monthly-prompt")).count(), 0, "12/31 也不跳");
  }, page);

  await test("「稍後再說」：同一天不再跳、隔天再跳一次；不支援分享圖片的瀏覽器改成顯示圖卡與下載", async () => {
    await setNow(page, "2027-01-10T12:00:00+08:00");
    await seedFoods(page, [{ name: "一月的火鍋", category: "staple" }]);
    await setNow(page, "2027-01-29T08:00:00+08:00");
    await toMap();
    await page.waitForSelector(T("monthly-prompt"));
    eq(await page.locator(T("mp-dots")).count(), 0, "只有一道時不顯示點點");
    await page.click(T("mp-later"));
    await toMap();
    eq(await page.locator(T("monthly-prompt")).count(), 0, "同一天不再跳");
    await setNow(page, "2027-01-30T08:00:00+08:00");
    await toMap();
    await page.waitForSelector(T("monthly-prompt"));
    await page.evaluate(() => (window.__noShare = true));
    await page.waitForTimeout(600);
    await page.click(T("mp-choose"));
    await page.waitForSelector(`${T("monthly-prompt")}[data-step="done"]`);
    eq(await page.evaluate(() => window.__shares.length), 0, "沒有呼叫分享");
    await page.waitForSelector(T("mp-card-img"));
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click(T("mp-share"))]);
    eq(dl.suggestedFilename(), "yum-catch-2027-01.png", "改成下載圖卡");
    await page.click(T("mp-finish"));
  }, page);

  await test("票選頁的「預覽月底卡片」：不管日期都能預覽（示範用）", async () => {
    await setNow(page, "2027-01-15T12:00:00+08:00");
    await page.reload();
    await goHash(page, "/monthly");
    await page.click(T("preview-prompt"));
    await page.waitForSelector(T("monthly-prompt"));
    await page.click(T("mp-close"));
    eq(await page.locator(T("monthly-prompt")).count(), 0, "可以關閉");
  }, page);

  await ctx.close();
}

// ===================================================================
const group = process.argv[2] ?? "all";
await ensureServer();
const t0 = Date.now();
try {
  if (group === "all" || group === "core") await groupCore();
  if (group === "all" || group === "denied") await groupDenied();
  if (group === "all" || group === "poor") await groupPoor();
  if (group === "all" || group === "failure") await groupFailure();
  if (group === "all" || group === "rewards") await groupRewards();
  if (group === "all" || group === "album") await groupAlbum();
  if (group === "all" || group === "layout") await groupLayout();
  if (group === "all" || group === "social") await groupSocial();
  if (group === "all" || group === "monthly") {
    await groupMonthly();
    await groupMonthlyPrompt();
  }

  currentGroup = "audit";
  console.log("\n[audit] 網路與隱私稽核（整個測試期間）");
  await test("沒有任何外連請求（除了 OSM 圖磚）", async () => {
    eq(net.violations, [], "違規外連");
  });
  await test("OSM 圖磚請求格式正確：只有 z/x/y、GET、無 body、有 Referer", async () => {
    assert(net.tiles.length > 0, "應該有發出圖磚請求");
    for (const t of net.tiles) {
      assert(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/.test(t.url), `圖磚網址含多餘資訊：${t.url}`);
      eq(t.method, "GET", "方法");
      assert(!t.hasBody, "不應有 body");
      assert(t.referer, "應帶 Referer（OSM 政策要求）");
    }
  });
  await test("頁面沒有未預期的 console 錯誤或 JS 例外", async () => {
    eq(net.pageErrors, [], "pageerror");
    eq(net.consoleErrors, [], "console.error");
  });
} finally {
  server?.kill();
}

const pass = results.filter((r) => r.ok).length;
const fail = results.length - pass;
console.log(`\n===== 結果：${pass} 通過 / ${fail} 失敗（共 ${results.length}，耗時 ${((Date.now() - t0) / 1000).toFixed(0)}s） =====`);
fs.writeFileSync(
  path.join(ART, `report-${group}.json`),
  JSON.stringify({ at: new Date().toISOString(), group, pass, fail, results, tileRequests: net.tiles.length, tileSample: net.tiles[0] ?? null, violations: net.violations, pageErrors: net.pageErrors, consoleErrors: net.consoleErrors, expectedConsoleErrors: net.expectedConsoleErrors.length }, null, 2),
);
process.exit(fail ? 1 : 0);

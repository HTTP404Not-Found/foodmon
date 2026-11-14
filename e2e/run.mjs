// 端對端測試：在真實 Chrome（headless、手機尺寸）上跑完整流程。
// 用法：node e2e/run.mjs [core|denied|poor|failure|all]   （預設 all）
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
  page.on("pageerror", (e) => net.pageErrors.push(String(e.message).slice(0, 200)));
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
    await page.click(T("view-orig"));
    eq(await page.getAttribute(T("preview-img"), "data-view"), "orig", "切到原圖");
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
    eq((await page.locator(T("wall-name")).first().textContent()).trim(), "芒果冰", "預設新→舊");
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
const group = process.argv[2] ?? "all";
await ensureServer();
const t0 = Date.now();
try {
  if (group === "all" || group === "core") await groupCore();
  if (group === "all" || group === "denied") await groupDenied();
  if (group === "all" || group === "poor") await groupPoor();
  if (group === "all" || group === "failure") await groupFailure();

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

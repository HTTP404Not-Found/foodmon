// 極簡 Service Worker：只快取「同源」資源，讓第二次起可離線開啟。
//  - App 外殼（HTML/JS/CSS/圖示）：install 時依建置清單「預先快取」（清單由 scripts/inject-sw.mjs 寫入）。
//  - 去背模型與 wasm（約 80 MB）：第一次使用時才快取（runtime cache）。
// 刻意不攔截跨網域請求：OpenStreetMap 圖磚一律直接走瀏覽器，
// 因為 OSM 政策不允許擅自快取/離線化其圖磚。
// 下面兩個佔位符會在 `npm run build` 後被取代；開發模式不會註冊 SW。
const VERSION = "food-dex-8328773bd1";
const SHELL = ["./","./assets/bg-Ciy2XiXG.js","./assets/index-Dm8Z7LQ3.css","./assets/index-muC5W7Bo.js","./icons/icon-192.png","./icons/icon-512.png","./index.html","./manifest.webmanifest"];
// 重要：許多伺服器/CDN（包含 vite preview）會回 `Vary: Origin`。<script type="module" crossorigin> 與
// <link crossorigin> 的請求帶有 Origin 標頭，而預先快取時的請求沒有，caches.match 會因 Vary 不符而「找不到」，
// 結果離線時 JS/CSS 載入失敗、整頁白畫面（E2E 實際重現）。這些都是同源、檔名帶雜湊的靜態檔，可安全忽略 Vary。
const MATCH_OPTS = { ignoreVary: true };

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 不碰第三方（含 OSM 圖磚）
  if (req.headers.has("range")) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put("./index.html", copy));
          }
          return res;
        })
        .catch(() => caches.match("./index.html", MATCH_OPTS)),
    );
    return;
  }

  event.respondWith(
    caches.match(req, MATCH_OPTS).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === "basic") {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});

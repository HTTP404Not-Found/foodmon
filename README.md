# 美食圖鑑 Food-Dex

把「拍下一道美食 → 自動去背 → 取名 → 放到你所在的位置 → 收進圖鑑牆」做成一個**純前端、資料只存本機**的手機網頁 App（PWA）。
靈感來自你提供的兩支 Demo 影片（貓咪圖鑑類 App），把「貓」換成「美食」，並保留核心流程。

> 先看這三點
> 1. **沒有後端、沒有帳號、沒有金鑰。** 圖片與位置只存在這支裝置的瀏覽器（IndexedDB）裡。
> 2. **去背在你的瀏覽器內執行**（模型隨專案一起部署，不連 IMG.LY 或任何 CDN）。
> 3. 執行時**唯一**的第三方連線是 `tile.openstreetmap.org`（地圖底圖，你已同意），只會帶 z/x/y 圖磚座標，**不會帶圖片或你的位置資料**。
> 4. **「任務與獎勵」是純前端示範版**：點數與票券存在使用者自己的瀏覽器，**任何人都能自己改**；店家與優惠**全是虛構的示範資料**，沒有任何真實合作。要發有真實價值的獎勵，必須先建好後端（見 [BACKEND-SPEC](docs/BACKEND-SPEC.md)，**尚未實作**）。

文件索引：[影片分析與功能對照表](docs/VIDEO-ANALYSIS.md)・[測試報告](docs/TEST-REPORT.md)・[任務與獎勵設計](docs/REWARDS-DESIGN.md)・[管理方式](docs/ADMIN.md)・[正式上線後端規格](docs/BACKEND-SPEC.md)

---

## 一、功能與狀態（誠實標示）

圖例：**已實作**＝程式已寫好；**已測試**＝我在這個環境實際跑過並通過；**待驗證**＝沒辦法在這個環境驗證，需要你在真機或真網路上確認。
「已測試」的環境是：桌面版 Google Chrome（headless，手機視窗尺寸模擬、假相機、模擬 GPS），**不是真正的 iPhone / Android**。

| 功能 | 已實作 | 已測試（Chrome 模擬） | 待驗證 |
|---|---|---|---|
| 相簿選圖 / 即時相機拍照 | ✅ | ✅ 選圖、假相機快門 | 真機相機權限、`capture` 開啟原生相機、HEIC |
| 本機自動去背（IS-Net small，WASM） | ✅ | ✅ 輸出為透明背景 PNG | 真實食物照片的去背品質、手機上的速度與記憶體 |
| 預覽（去背後／原圖切換） | ✅ | ✅ | — |
| 品質提醒（主體太小／整張都保留） | ✅ | 判斷邏輯：✅ 單元測試；**畫面顯示：未測試**（合成圖不會觸發） | 真實照片上是否合理 |
| 去背失敗訊息、重新處理 | ✅ | ✅ 模型檔載入失敗 → 顯示錯誤 → 修復後重試成功；壞圖片 | — |
| 命名（儲存前即時預覽、必填、可再編輯） | ✅ | ✅ | — |
| 類別 / 標籤 / 備註 | ✅ | ✅ | — |
| 取得 GPS 位置、精度分級（良好 ≤50 m／普通 ≤150 m／不足 >150 m） | ✅ | ✅ 精度 ±20 m 與 ±1500 m（模擬） | 真實 GPS 行為、室內精度 |
| 定位被拒／失敗 → 手動選點（點地圖或拖曳圖釘） | ✅ | ✅ 權限被拒 → 手動選點 → 儲存為 `manual` | iOS Safari 的權限提示與「重設權限」流程 |
| 儲存後在地圖上的目前位置顯示美食圖釘 | ✅ | ✅ | 真實 OSM 底圖（見下） |
| 圖鑑相簿（筆記本風格：活頁環、貼紙感去背圖、依類別上色的名稱絲帶、每頁 2×3 翻頁與滑動、點進詳情、排序） | ✅ | ✅ 版面、翻頁、滑動、長名稱、返回記住頁碼、刪除後頁數（桌面 Chrome 手機尺寸，滑動以滑鼠拖曳模擬） | 真機觸控滑動手感、小螢幕（高度 <800 px）需要捲動才看到翻頁鈕 |
| 改名／刪除後，圖鑑牆、地圖、詳情、資料庫同步 | ✅ | ✅ | — |
| 「好不好吃」評價（新增時或詳情頁設定，選填）→ 圖鑑星星（**依你指定：好吃＝1 星、不好吃＝4 星**；未評價＝灰色空星） | ✅ | ✅ 設定／取消／資料庫／相簿同步；舊資料沒有此欄位也正常 | 規則是否符合你的本意（見下方說明） |
| 空狀態（地圖、圖鑑牆） | ✅ | ✅ | — |
| 重新啟動後資料仍在 | ✅ | ✅ 關閉瀏覽器再用同一個設定檔開啟 | iOS Safari 儲存清除政策（見「已知限制」） |
| 離線開啟 App、離線重新去背 | ✅ | ✅ | 真機 PWA 安裝後的離線行為 |
| 隱私稽核（不連第三方、圖磚只帶 z/x/y） | ✅ | ✅ 全程攔截並記錄所有外連 | 真實 OSM 圖磚載入與 Referer 是否被接受 |
| 安裝到主畫面（PWA manifest + Service Worker） | ✅ | 僅驗證 SW 啟用與快取 | 真機「加入主畫面」、全螢幕外觀 |
| 每日探索任務（4 個；台北時間每日 00:00 重置；跨日、領取、不重複領取） | ✅ | ✅ 單元＋真瀏覽器（含雙擊領取、換日、調回時鐘） | 真機長時間使用 |
| 成就（10 個）與收藏點數、點數明細（獲得／兌換／退點／調整，可對帳） | ✅ | ✅ 解鎖只發一次、餘額不為負、帳本一致 | — |
| 獎勵中心：優惠券／限時折扣／合作兌換活動（**示範資料**）：兌換→扣點→發示範票券→示範核銷 | ✅ | ✅ 連點只扣一次、庫存、已結束／未開始／售罄／點數不足、重複核銷被拒、取消退點 | **真實店家與後端核銷：沒有做** |
| 紀念收藏品（鑰匙圈、貼紙；自取，狀態：已兌換→待領取→已完成） | ✅ | ✅ 沒有「已出貨」、沒有收件資料欄位 | **真實物流／寄送：沒有做** |
| 獎勵系統故障時收藏流程照常；既有收藏升級後回填 | ✅ | ✅ 注入資料庫故障、刪除獎勵資料庫後重啟 | — |

**不在這個版本裡的東西**（影片有，但我刻意沒做，或做不了）：寵物包／稀有度／小遊戲／廣告（點數、任務、成就為你後來要求新增，見上表；它們不是影片裡那套 XP／金幣系統的還原）、即時「偵測到貓」的相機提示、**反向地理編碼（街道名稱）**（會把位置送到第三方，你沒同意）、地圖標記聚合、帳號與雲端同步、匯出／匯入備份、去背邊緣微調滑桿。詳見 [功能對照表](docs/VIDEO-ANALYSIS.md)。

---

## 二、執行方式

需求：Node.js 22（開發與測試用的是 22.23）、npm。第一次安裝需要網路（會下載去背模型資料套件，體積大）。

```bash
npm install
npm run build        # 複製去背模型到 public/bgremoval（約 82 MB）→ 型別檢查 → 打包 → 產生離線快取清單
npm run preview      # 以 http://localhost:4173 提供 dist/
```

- 開發模式：`npm run dev`（`http://localhost:5173`，同網段可用 `http://<電腦IP>:5173`）。開發模式**不註冊 Service Worker**。
- 單元測試：`npm test`（135 個，vitest + fake-indexeddb）。
- 端對端測試：`npm run build` 之後執行 `npm run test:e2e`。需要系統 Chrome（預設 `/usr/bin/google-chrome`，可用 `CHROME_PATH` 指定）。完整跑一次約 3–4 分鐘，報告寫到 `e2e/artifacts/`。可只跑一組：`node e2e/run.mjs core|denied|poor|failure|rewards|album|layout`。
- 部署：把 `dist/` 放到任何**靜態、HTTPS** 主機即可（`base` 為 `./`，可放在子路徑）。

### 在手機上試用（重要）

相機（`getUserMedia`）與定位（Geolocation）在瀏覽器中**只能在安全環境（HTTPS 或 localhost）使用**。所以：

- 正式使用：部署到 HTTPS 網址，用手機 Safari / Chrome 開啟。
- 區網測試：`npm run dev:https` 會用自簽憑證開 HTTPS（`https://<電腦IP>:5173`）。手機會出現憑證警告；**自簽憑證下相機／定位能不能用依瀏覽器而異，我沒在真機驗證，列為待驗證**。若不行，請改用正式 HTTPS 部署，或用 `ngrok`／`cloudflared` 這類隧道工具（這會讓流量經過該服務，請自行評估）。
- 即使相機不可用，仍可用「從相簿選圖」完成整個流程；定位不可用時可手動選點。
- iPhone：請務必**加入主畫面**使用（見下方「已知限制」）。

---

## 三、技術方案

| 項目 | 選擇 |
|---|---|
| 前端 | Vite + TypeScript + Preact（hash 路由、無 UI 框架） |
| 地圖 | Leaflet 1.9 + OpenStreetMap 官方圖磚（已顯示 © OpenStreetMap contributors） |
| 去背 | `@imgly/background-removal` 1.4.5（IS-Net small 量化模型 ≈44 MB），經 onnxruntime-web 在瀏覽器內推論（WASM、單執行緒 SIMD） |
| 資料 | IndexedDB（庫 `food-dex`、表 `foods`）。**一筆記錄同時存**：去背 PNG、縮圖原圖 JPEG、名稱、類別、標籤、備註、位置 ⇒ 圖鑑牆、地圖圖釘、詳情都從同一份資料產生，名稱／圖片／位置不會對不上 |
| 獎勵資料 | 另一個 IndexedDB 庫 `food-dex-rewards`（事件、點數帳本、成就、票券）。與食物資料分開，壞掉或清掉都不影響食物收藏。詳見 [REWARDS-DESIGN](docs/REWARDS-DESIGN.md) |
| 離線 | Service Worker：App 外殼於安裝時預先快取（清單由 `scripts/inject-sw.mjs` 在建置時寫入）；去背模型第一次使用時才快取；**不攔截任何跨網域請求**（OSM 政策不允許擅自離線化圖磚） |

### 去背做法（你要求說明）

- **做在哪裡**：使用者的瀏覽器內，圖片不離開裝置。
- **用什麼**：IS-Net（small）模型 + onnxruntime-web。模型與 WASM 由本專案 `public/bgremoval/` 自行提供（`scripts/copy-bg-assets.mjs` 從 npm 套件複製，約 82 MB，不進原始碼壓縮檔，`npm run build` 會自動重生）。
- **外部 API／費用**：沒有。不需要金鑰、不計費、執行時不連任何服務。
- **授權**：`@imgly/background-removal` 採 **AGPL-3.0**（見其 `LICENSE.md`）。若你要散布或以網路服務形式提供這個 App，AGPL 要求你提供對應的完整原始碼；若有商用疑慮，請先諮詢法務或改用其他模型。其餘主要依賴：Leaflet（BSD-2）、Preact（MIT）、onnxruntime-web（MIT）。
- **效能**：因為沒有開啟 COOP/COEP（開了會讓 OSM 圖磚圖片載不進來），推論為單執行緒。在這個沙箱的桌面 Chrome 上，首次載入模型＋去背約 11–16 秒（本機伺服器，不含從網路下載模型的時間）。**手機上的實際時間沒有量過（待驗證）**，低階手機可能明顯更慢。

### 位置的定義

影片裡只看到**地圖上的圖釘**（沒有 AR 疊加、也不是只在螢幕上擺位置），所以本專案的「目前位置」＝**儲存當下的 GPS 座標，以圖釘顯示在地圖上**。三種概念沒有混用：

1. **GPS 地圖圖釘**（本專案實作的）
2. 螢幕上的擺放位置（沒做）
3. AR 實景疊加（沒做）

取得流程：進入「放在哪裡？」步驟 → `watchPosition`（高精度）→ 保留目前最佳一筆，精度 ≤30 m 或滿 12 秒就停止。精度 >150 m 會顯示警告，儲存鈕改為「精度不足，仍要儲存」（警告、不阻擋）。權限被拒、無法定位、逾時會顯示原因，並引導手動選點。

---

## 四、專案結構

```
src/
  App.tsx, router.ts, main.tsx        外殼、路由、SW 註冊（僅 production）
  types.ts, db.ts, store.ts           資料模型、IndexedDB、記憶體狀態
  bg.ts, image.ts                     去背流程、圖片處理（解碼 / 縮圖 / 裁切 / 品質檢查）
  geo.ts                              定位、精度分級、錯誤分類
  rewards/                            任務與獎勵引擎（config.ts／catalog.ts 是管理者要改的設定檔）
    time・stats・events・quests・achievements・ledger・redeem・snapshot・sync・demo …
  components/
    MapScreen / CollectionScreen / DetailScreen
    add/ CameraStep → ProcessingView → PreviewStep → FormStep → LocationStep（AddFlow 串起來）
    album.tsx                         圖鑑相簿的類別小圖示、星星
    rewards/ 任務、成就、點數、獎勵中心與詳情、我的票券、示範核銷台、示範工具
public/sw.js, manifest.webmanifest    PWA（sw.js 內有建置時被取代的佔位符）
scripts/copy-bg-assets.mjs            複製去背模型
scripts/inject-sw.mjs                 建置後寫入離線快取清單與版本
e2e/run.mjs                           端對端測試（playwright-core + 系統 Chrome）
docs/                                 影片分析、測試報告、任務與獎勵設計、管理方式、後端規格
```

---

## 五、已知限制與待辦（請讀）

1. **資料只存在這支裝置的瀏覽器裡，而且目前沒有匯出／備份功能。** 清除網站資料、換手機、解除安裝都會遺失。
2. **iPhone 的儲存清除政策**：依 WebKit 官方說明，Safari 在「連續七天使用 Safari 卻沒有與該網站互動」時，會清除該網站的所有可由腳本寫入的儲存（含 IndexedDB、Service Worker 快取）；**加入主畫面的網頁 App 則使用獨立計數、不受此限**（[WebKit：7-Day Cap](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)、[WebKit：主畫面 App 豁免](https://webkit.org/blog/11338/cname-cloaking-and-web-privacy/)）。所以 iPhone 請加入主畫面使用。App 儲存後會呼叫 `navigator.storage.persist()`，但**結果不保證**（headless Chrome 測得回傳 `false`；Safari／真機行為待驗證）。
3. **離線時地圖底圖不會顯示**（OSM 圖磚不快取）；圖釘與圖鑑牆仍可用。
4. **真實 OSM 圖磚沒有在這個環境驗證**（沙箱網路只開放 npm／GitHub）。E2E 以 1×1 圖片取代圖磚，只驗證「請求格式正確（GET、只有 z/x/y、帶 Referer）」。OSM 公用圖磚有[使用政策](https://operations.osmfoundation.org/policies/tiles/)，流量大時請自備圖磚服務。
5. **真機未驗證**：iOS Safari、Android Chrome 的相機、GPS、PWA 安裝、檔案選擇器、HEIC 解碼。
6. **去背品質**只用合成圖（盤中的麵）測過。真實食物（湯、透明容器、反光餐具、背景與食物同色）的效果未知，所以提供「去背後／原圖」對照與「重新處理」。
7. 去背套件**不支援中途取消**：按「取消」或逾時只是停止等待，背景運算仍會跑完。
8. 同一地點的多個圖釘會重疊（沒有聚合）；詳情頁的小地圖只顯示該筆。
9. 建置時會有一則 `eval` 警告（來自 onnxruntime-web）。實際執行時是否會走到那段程式**沒有驗證**；若部署時設定嚴格的內容安全政策（CSP），請另外實測（WebAssembly 本身也需要 CSP 允許 `wasm-unsafe-eval`）。
10. UI 只有繁體中文。
11. **`npm audit` 會回報 3 個 high（依賴鏈：`@imgly/background-removal` → `lodash` ≤4.17.23、`zod` ≤4.6.5）。** 我的判斷是實際利用面很小——去背套件只從 lodash 匯入 `memoize`（沒用到被通報的 `_.template`／`_.unset` 等），zod 只驗證本專案寫死的設定物件，不處理使用者輸入——**但這是推論，不是滲透測試的結果**。我也試過 `npm audit fix`：它會把去背套件從 1.4.5 升到 1.7.0（會動到我已驗證過的模型資源配置），且 zod 的通報仍無法消除，所以**沒有採用**；`package.json` 把兩個去背套件固定在 1.4.5。要升級請重新跑完整測試。
12. **任務與獎勵的限制**（完整清單見 [REWARDS-DESIGN §九](docs/REWARDS-DESIGN.md)）：全部可被使用者竄改；庫存與每人限量只在單一裝置內有意義；「不同地點」依賴可被偽造的 GPS；示範核銷台的 PIN 寫在前端；真機上的任務與獎勵頁面沒有實測。

---

## 六、這次開發中實際抓到並修好的問題

第 1 項由型別檢查發現，第 2–4 項由實跑 E2E 發現（細節與驗證方式見 [測試報告](docs/TEST-REPORT.md)）：

1. **型別檢查抓到執行期錯誤**：`Geolocation.clearWatchPosition` 不存在，應為 `clearWatch`（否則停止定位會丟例外）。
2. **離線重新整理白畫面**：Service Worker 原本只預先快取 `index.html`，帶雜湊的 JS/CSS 沒進快取。→ 建置時產生預先快取清單。
3. **離線仍白畫面（第二層原因）**：伺服器回 `Vary: Origin`，而 `<script type="module" crossorigin>` 的請求帶 Origin、預先快取時沒有，`caches.match` 因 Vary 不符而找不到。→ 同源且檔名帶雜湊的資源改用 `ignoreVary`。
4. **模型載入失敗後「重新處理」無效**：去背套件內部用 lodash `memoize` 快取初始化結果，**連失敗也一起快取**，重試不會再發任何請求。→ 失敗後換快取鍵（成功時不換，避免重複載入模型）。

---

## 授權

本專案程式碼由你自行決定授權；但因為依賴 AGPL-3.0 的 `@imgly/background-removal`，散布時請遵守 AGPL 的規定。

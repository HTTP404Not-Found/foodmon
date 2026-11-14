# 管理方式：維護任務、獎勵、庫存、活動期間與核銷權限

> 目前沒有後台網頁，也沒有伺服器。**管理 ＝ 修改原始碼裡的兩個設定檔 → 跑檢查 → 重新建置部署。** 這是示範版能誠實提供的方式；正式版的後台需要後端（見 [BACKEND-SPEC.md](BACKEND-SPEC.md)）。
> 注意：這是靜態網站，**所有人看到的是同一份設定**；**庫存在每個人的瀏覽器裡各算各的**，無法由管理者集中控管。

## 一、要改哪裡

| 想改什麼 | 檔案 | 欄位 |
|---|---|---|
| 每日任務（內容、門檻、獎勵點數） | `src/rewards/config.ts` → `QUESTS` | `title` `desc` `condition` `metric`（`validCount`／`newNames`／`distinctPlaces`）`target` `reward` |
| 成就 | `src/rewards/config.ts` → `ACHIEVEMENTS` | `metric`（`validTotal`／`distinctNamesTotal`／`distinctPlacesTotal`／`streakDays`／`questClaims`）`target` `reward` `group` |
| 重置時間／領取寬限／防刷參數 | `src/rewards/config.ts` → `RULES` | `tzOffsetMin`（480＝台北）`claimGraceDays` `valid.dailyValidCap` `valid.dupPlaceRadiusM` `place.gpsMaxAccuracyM` `place.distinctMinDistanceM` |
| 獎勵（新增、下架、庫存、活動期間） | `src/rewards/catalog.ts` → `DEMO_REWARDS` | 見下表 |
| 店家與門市 | `src/rewards/catalog.ts` → `DEMO_MERCHANTS` | `id` `name` `outlets` `demoPin` |
| 核銷權限（誰能核銷） | 同上的 `demoPin` | 示範用 4 位數 PIN；**不是安全機制** |
| 關閉示範工具（發點數、重置） | `RULES.demoTools` | 設為 `false`；`/demo` 頁面的按鈕會被拒絕 |

> 修改任務／成就門檻後，已解鎖的成就與已發的點數**不會被回溯修改**（帳本是 append-only）。調低門檻會讓還沒解鎖的人更容易解鎖；調高門檻**不會**收回已解鎖的。

### 獎勵欄位（`RewardDef`）

| 欄位 | 說明 |
|---|---|
| `id` | 唯一編號。**上線後不要改**（票券以它關聯獎勵） |
| `kind` | `coupon` 優惠券／`discount` 限時折扣／`partner-event` 合作活動／`souvenir` 紀念品 |
| `name` `description` | 名稱與說明 |
| `art` | 自繪佔位圖：`dumpling` `drink` `dessert` `bowl` `ticket` `keychain` `sticker`（換圖需改 `art.ts`） |
| `merchantId` `outlets` | 合作店家與適用門市（門市必須屬於該店家） |
| `cost` | 所需點數（正整數） |
| `supply` | 總供給量；`0` ＝ 已兌換完畢（用來下架或展示售罄） |
| `perUserLimit` | 每台裝置最多兌換幾張（已退點的不算；已使用的仍算） |
| `eventStart` `eventEnd` | 活動期間（用 `taipeiToMs("2026-11-01")` 寫台北時間） |
| `validDays` | 兌換後票券有效天數 |
| `restrictions` | 使用限制條列；**示範資料必須保留「示範資料，非真實優惠…」那一行** |
| `method` | `qr`／`code`／`pickup`（紀念品必須是 `pickup`，優惠券不可用 `pickup`） |
| `refundWindowMin` | 兌換後多久內可自行取消退點（分鐘）；`0` ＝ 不可取消 |

**下架**：把 `eventEnd` 設成過去的時間（畫面顯示「活動已結束」，已發出的票券不受影響），或把 `supply` 設為 `0`。直接刪掉項目會讓已兌換的票券找不到對應獎勵，**不建議**。

## 二、改完怎麼檢查

```bash
npm test                              # 全部單元測試（含「目錄與設定驗證」）
npx vitest run -t 目錄與設定驗證        # 只跑設定檢查
npm run build                         # 型別檢查＋打包
npm run test:e2e                      # 端對端（需要系統 Chrome）
```

「目錄與設定驗證」（`validateCatalog`）會檢查：店家名稱必含「示範」、PIN 為 4 位數字、店家至少一間門市、獎勵 id 不重複、店家存在、門市屬於該店家、點數／供給量／限量／有效天數／退點時限為合法數字、活動結束晚於開始、紀念品只能 `pickup` 且只有紀念品能用 `pickup`、使用限制必須含「示範」聲明。失敗訊息會指出是哪一個獎勵的哪一個欄位。
成就與任務的設定另有測試（成就 id 唯一、累積門檻遞增、獎勵為正整數），包含在 `npm test` 裡。

> 兩條「示範」檢查是**刻意**的：要換成真實店家與優惠時它們會失敗，提醒你**不要在沒有後端核銷的情況下把真實內容放上去**（假票券看起來像真的會誤導使用者）。真的上線時請依 BACKEND-SPEC 改由後端提供目錄，並移除這兩條檢查。

## 三、部署與資料遷移

1. 修改設定 → 檢查通過 → `npm run build` → 把 `dist/` 放上靜態主機（GitHub Pages 的 `gh-pages` 分支即是）。
2. **使用者資料不需要手動遷移**：
   - 食物收藏在 `food-dex` 資料庫，**本次更新沒有改它的結構**（只多一個選填欄位 `coverage`）。
   - 獎勵資料在新的 `food-dex-rewards`，第一次開啟時自動建立，並把既有收藏**回填**成事件（成就補發、過去的任務不補、今天的任務可領）。細節與測試見 [REWARDS-DESIGN.md](REWARDS-DESIGN.md) 第八節。
3. **回滾**：依程式結構判斷，舊版 App 只開啟 `food-dex`、不會讀寫 `food-dex-rewards`，所以退回舊版應該不會損壞食物資料；獎勵資料會留在使用者瀏覽器裡（舊版看不到，再升級回來會接著用）。**這一點我沒有實際測試過回滾。**
4. Service Worker 的快取版本號在每次建置時會變（`inject-sw`），使用者重新開啟 App 後會取得新版；若遇到舊畫面，關閉所有分頁後重開。

## 四、示範工具（`/demo` 頁面，`RULES.demoTools` 為 `true` 時可用）

| 工具 | 作用 | 提醒 |
|---|---|---|
| 發放 100 示範點數 | 帳本新增一筆「調整」 | 讓你不用拍很多張照片就能測兌換流程 |
| 重新檢查帳本 | `verifyLedger` 對帳 | — |
| 重置時鐘防護 | 清除「看過的最晚時間」 | 測試用；會讓使用者能把時間調回去 |
| 重置獎勵資料 | 清空整個獎勵資料庫（**不影響食物收藏**） | 重啟 App 後會重新回填事件並重發成就點數 |
| 目錄檢查 | 顯示 `validateCatalog` 結果 | — |

**正式版請把 `RULES.demoTools` 設為 `false`**，並移除示範核銷台（`/merchant`）。

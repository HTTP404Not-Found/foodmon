import { COVERAGE_MAX, COVERAGE_MIN } from "../image";

/**
 * 任務／成就／點數的集中設定（管理方式：直接修改此檔，測試會驗證設定合法）。
 * 門檻、獎勵點數、規則都只在這裡定義，畫面與引擎都讀這裡。
 */

export const RULES = {
  /** 每日以台北時間（UTC+8，無日光節約）切日，與裝置時區無關 */
  tzOffsetMin: 480,
  tzLabel: "台北時間 (UTC+8)",
  /** 任務完成後，到「隔日結束」前都可領取（寬限 1 天） */
  claimGraceDays: 1,
  /** 有效收藏判定 */
  valid: {
    coverageMin: COVERAGE_MIN,
    coverageMax: COVERAGE_MAX,
    /** 同名稱＋距離在此範圍內＋同一天 → 視為重複 */
    dupPlaceRadiusM: 100,
    /** 每日最多計入 N 筆有效收藏（防刷量） */
    dailyValidCap: 10,
  },
  place: {
    /** GPS 精度需 ≤ 此值才可用於「不同地點」 */
    gpsMaxAccuracyM: 150,
    /** 兩個地點相距 ≥ 此值才算「不同地點」 */
    distinctMinDistanceM: 300,
  },
  /** 時鐘被調回超過此毫秒數，畫面顯示提醒 */
  clockSkewWarnMs: 5 * 60_000,
  /** 示範工具（發示範點數、重置資料、核銷台）。正式版應關閉並改由後端處理 */
  demoTools: true,
  demoGrantPoints: 100,
} as const;

// ───────── 每月美食票選 ─────────

/**
 * 每月美食票選（5.X）：以台北時間的月份為準。
 * - 當月隨時可投、月底前可改；月份結束自動鎖定。
 * - 下個月的前 graceDays 天，還沒投的人可以「補投」上個月（已投過的不能再改）。
 * - 每個月第一次投票給 reward 點（改票、補投後再改都不會重複給；冪等鍵 vote:YYYY-MM）。
 * - 每月最後 promptDays 天，還沒選的人打開地圖會跳出卡片提醒（每天最多一次）。
 */
export const MONTHLY_VOTE = {
  graceDays: 7,
  reward: 30,
  /** 站內推薦附言的字數上限 */
  messageMax: 100,
  /** 每月最後 N 天，還沒選的人打開地圖會跳出「本月最愛」卡片（每天最多一次） */
  promptDays: 3,
} as const;

// ───────── 每日任務 ─────────

export type QuestMetric = "validCount" | "newNames" | "distinctPlaces";

export interface QuestDef {
  id: string;
  title: string;
  desc: string;
  /** 完成條件（顯示用，與 metric/target 一致） */
  condition: string;
  metric: QuestMetric;
  target: number;
  reward: number;
}

export const QUESTS: readonly QuestDef[] = [
  {
    id: "collect-1",
    title: "今日第一口",
    desc: "新增 1 筆有效的食物收藏。",
    condition: "今天新增 1 筆有效收藏",
    metric: "validCount",
    target: 1,
    reward: 10,
  },
  {
    id: "collect-3",
    title: "美食收集家",
    desc: "一天內新增 3 筆有效收藏。",
    condition: "今天新增 3 筆有效收藏",
    metric: "validCount",
    target: 3,
    reward: 20,
  },
  {
    id: "new-name-1",
    title: "嚐鮮時間",
    desc: "收藏 1 個以前沒收藏過的新名稱。",
    condition: "今天收藏 1 個從未用過的食物名稱",
    metric: "newNames",
    target: 1,
    reward: 15,
  },
  {
    id: "places-2",
    title: "走出舒適圈",
    desc: "在 2 個不同地點各記錄一筆（需 GPS 定位、相距 300 公尺以上）。",
    condition: "今天在 2 個相距 ≥300 m 的 GPS 地點各收藏 1 筆",
    metric: "distinctPlaces",
    target: 2,
    reward: 25,
  },
];

// ───────── 成就 ─────────

export type AchievementMetric =
  | "validTotal"
  | "distinctNamesTotal"
  | "distinctPlacesTotal"
  | "streakDays"
  | "questClaims";

export interface AchievementDef {
  id: string;
  title: string;
  desc: string;
  condition: string;
  group: "首次" | "累積" | "探索" | "持續";
  metric: AchievementMetric;
  target: number;
  reward: number;
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: "first-collect", title: "第一口", desc: "完成第一筆有效收藏。", condition: "累積 1 筆有效收藏", group: "首次", metric: "validTotal", target: 1, reward: 20 },
  { id: "collect-5", title: "小有收穫", desc: "累積 5 筆有效收藏。", condition: "累積 5 筆有效收藏", group: "累積", metric: "validTotal", target: 5, reward: 30 },
  { id: "collect-20", title: "圖鑑常客", desc: "累積 20 筆有效收藏。", condition: "累積 20 筆有效收藏", group: "累積", metric: "validTotal", target: 20, reward: 60 },
  { id: "collect-50", title: "美食收藏家", desc: "累積 50 筆有效收藏。", condition: "累積 50 筆有效收藏", group: "累積", metric: "validTotal", target: 50, reward: 120 },
  { id: "names-10", title: "口味多樣", desc: "收藏 10 種不同名稱的食物。", condition: "累積 10 個不同的食物名稱", group: "累積", metric: "distinctNamesTotal", target: 10, reward: 50 },
  { id: "places-3", title: "小小探險家", desc: "在 3 個不同地點記錄食物（GPS、相距 300 公尺以上）。", condition: "累積 3 個不同 GPS 地點", group: "探索", metric: "distinctPlacesTotal", target: 3, reward: 40 },
  { id: "places-10", title: "城市尋味者", desc: "在 10 個不同地點記錄食物。", condition: "累積 10 個不同 GPS 地點", group: "探索", metric: "distinctPlacesTotal", target: 10, reward: 100 },
  { id: "streak-3", title: "三日不間斷", desc: "連續 3 天都有有效收藏。", condition: "連續 3 天（台北時間）有有效收藏", group: "持續", metric: "streakDays", target: 3, reward: 40 },
  { id: "streak-7", title: "一週美食日記", desc: "連續 7 天都有有效收藏。", condition: "連續 7 天（台北時間）有有效收藏", group: "持續", metric: "streakDays", target: 7, reward: 100 },
  { id: "quest-10", title: "任務達人", desc: "累計領取 10 次每日任務獎勵。", condition: "累計領取 10 次任務獎勵", group: "持續", metric: "questClaims", target: 10, reward: 50 },
];

import type { RewardKind } from "./types";
import { DAY, taipeiToMs } from "./time";

/**
 * 獎勵目錄（管理方式：修改此檔。`npm test` 內的「目錄與設定驗證」測試會檢查內容合法）。
 *
 * ⚠️ 以下全部是「示範資料」：店家、地址、優惠、商品皆為虛構，沒有任何真實合作。
 *    要換成真實內容，請依 docs/ADMIN.md 的欄位說明替換，並串接真實的後端核銷服務。
 */

export interface Merchant {
  id: string;
  name: string;
  outlets: string[];
  /** 示範核銷台 PIN。這不是安全機制（前端程式碼可被查看），正式版由後端驗證店員身分 */
  demoPin: string;
}

export type ArtKind = "dumpling" | "drink" | "dessert" | "bowl" | "ticket" | "keychain" | "sticker";

export interface RewardDef {
  id: string;
  kind: RewardKind;
  name: string;
  description: string;
  art: ArtKind;
  merchantId: string;
  /** 適用門市（可為多間） */
  outlets: string[];
  cost: number;
  /** 總供給量；0 = 已兌換完畢 */
  supply: number;
  /** 每人（每台裝置）最多可持有的有效兌換數 */
  perUserLimit: number;
  /** 活動期間（毫秒，含頭尾） */
  eventStart: number;
  eventEnd: number;
  /** 兌換後票券的有效天數 */
  validDays: number;
  restrictions: string[];
  /** 兌換方式：qr = 出示 QR Code 與代碼；code = 出示代碼；pickup = 到店出示取貨碼 */
  method: "qr" | "code" | "pickup";
  /** 兌換後多久內可自行取消並退點（分鐘）；0 = 不可取消 */
  refundWindowMin: number;
}

const T = taipeiToMs;

export const DEMO_MERCHANTS: readonly Merchant[] = [
  { id: "m-steam", name: "【示範】小蒸籠點心屋", outlets: ["示範一店（虛構）", "示範二店（虛構）"], demoPin: "1111" },
  { id: "m-moon", name: "【示範】月見甜品工房", outlets: ["示範本店（虛構）"], demoPin: "2222" },
  { id: "m-green", name: "【示範】青藤蔬食廚房", outlets: ["示範中山店（虛構）"], demoPin: "3333" },
  { id: "m-dex", name: "【示範】美食圖鑑週邊櫃台", outlets: ["示範取貨點（虛構）"], demoPin: "4444" },
];

const DEMO_NOTE = "示範資料，非真實優惠，不可於任何實體店家使用";

export const DEMO_REWARDS: readonly RewardDef[] = [
  {
    id: "demo-coupon-dumpling",
    kind: "coupon",
    name: "招牌點心 9 折券",
    description: "示範用餐廳優惠券：招牌蒸點心單品 9 折。",
    art: "dumpling",
    merchantId: "m-steam",
    outlets: ["示範一店（虛構）", "示範二店（虛構）"],
    cost: 60,
    supply: 20,
    perUserLimit: 2,
    eventStart: T("2026-01-01"),
    eventEnd: T("2027-12-31T23:59"),
    validDays: 30,
    restrictions: ["每次限用 1 張", "不得與其他優惠併用", "外帶不適用", DEMO_NOTE],
    method: "qr",
    refundWindowMin: 30,
  },
  {
    id: "demo-coupon-drink",
    kind: "coupon",
    name: "飲品買一送一券",
    description: "示範用餐廳優惠券：指定飲品買一送一。",
    art: "drink",
    merchantId: "m-moon",
    outlets: ["示範本店（虛構）"],
    cost: 80,
    supply: 10,
    perUserLimit: 1,
    eventStart: T("2026-01-01"),
    eventEnd: T("2027-12-31T23:59"),
    validDays: 30,
    restrictions: ["限內用", "送的飲品為同價位或較低價", DEMO_NOTE],
    method: "qr",
    refundWindowMin: 30,
  },
  {
    id: "demo-limited-dessert",
    kind: "discount",
    name: "限時甜品 85 折",
    description: "示範用限時折扣：活動期間內兌換，甜品 85 折。",
    art: "dessert",
    merchantId: "m-moon",
    outlets: ["示範本店（虛構）"],
    cost: 40,
    supply: 5,
    perUserLimit: 1,
    eventStart: T("2026-11-01"),
    eventEnd: T("2026-12-31T23:59"),
    validDays: 14,
    restrictions: ["限活動期間兌換", "每次限用 1 張", DEMO_NOTE],
    method: "qr",
    refundWindowMin: 30,
  },
  {
    id: "demo-event-sidedish",
    kind: "partner-event",
    name: "合作店家兌換活動：小菜一份",
    description: "示範用合作店家活動：憑兌換碼到店換小菜一份。",
    art: "bowl",
    merchantId: "m-green",
    outlets: ["示範中山店（虛構）"],
    cost: 50,
    supply: 8,
    perUserLimit: 1,
    eventStart: T("2026-10-01"),
    eventEnd: T("2027-03-31T23:59"),
    validDays: 21,
    restrictions: ["需先口頭告知店員參加活動", "小菜款式依當日供應", DEMO_NOTE],
    method: "code",
    refundWindowMin: 30,
  },
  {
    id: "demo-event-ended",
    kind: "partner-event",
    name: "夏日冰品兌換活動（已結束）",
    description: "示範用：活動已結束，用來展示「活動已結束」的畫面。",
    art: "dessert",
    merchantId: "m-moon",
    outlets: ["示範本店（虛構）"],
    cost: 30,
    supply: 10,
    perUserLimit: 1,
    eventStart: T("2026-06-01"),
    eventEnd: T("2026-08-31T23:59"),
    validDays: 14,
    restrictions: [DEMO_NOTE],
    method: "code",
    refundWindowMin: 0,
  },
  {
    id: "demo-event-upcoming",
    kind: "partner-event",
    name: "新年開運兌換活動（即將開始）",
    description: "示範用：活動尚未開始，用來展示「尚未開始」的畫面。",
    art: "ticket",
    merchantId: "m-steam",
    outlets: ["示範一店（虛構）"],
    cost: 70,
    supply: 30,
    perUserLimit: 1,
    eventStart: T("2027-01-01"),
    eventEnd: T("2027-02-28T23:59"),
    validDays: 14,
    restrictions: [DEMO_NOTE],
    method: "code",
    refundWindowMin: 30,
  },
  {
    id: "demo-souvenir-keychain",
    kind: "souvenir",
    name: "吉祥物「小食精靈」鑰匙圈",
    description: "示範用紀念品：原創吉祥物（佔位圖，非真實商品）。到示範取貨點領取，不提供寄送。",
    art: "keychain",
    merchantId: "m-dex",
    outlets: ["示範取貨點（虛構）"],
    cost: 150,
    supply: 5,
    perUserLimit: 1,
    eventStart: T("2026-01-01"),
    eventEnd: T("2027-12-31T23:59"),
    validDays: 14,
    restrictions: ["僅限自取（無物流）", "逾期未領視為放棄，不退點", DEMO_NOTE],
    method: "pickup",
    refundWindowMin: 30,
  },
  {
    id: "demo-souvenir-sticker",
    kind: "souvenir",
    name: "限量貼紙組（示範）",
    description: "示範用紀念品：食物插畫貼紙一組 4 張（佔位圖，非真實商品）。",
    art: "sticker",
    merchantId: "m-dex",
    outlets: ["示範取貨點（虛構）"],
    cost: 90,
    supply: 10,
    perUserLimit: 2,
    eventStart: T("2026-01-01"),
    eventEnd: T("2027-12-31T23:59"),
    validDays: 14,
    restrictions: ["僅限自取（無物流）", "逾期未領視為放棄，不退點", DEMO_NOTE],
    method: "pickup",
    refundWindowMin: 30,
  },
  {
    id: "demo-souvenir-soldout",
    kind: "souvenir",
    name: "角色周邊：小食精靈玩偶（示範・已兌換完畢）",
    description: "示範用：供給量為 0，用來展示「已兌換完畢」的畫面。",
    art: "keychain",
    merchantId: "m-dex",
    outlets: ["示範取貨點（虛構）"],
    cost: 300,
    supply: 0,
    perUserLimit: 1,
    eventStart: T("2026-01-01"),
    eventEnd: T("2027-12-31T23:59"),
    validDays: 14,
    restrictions: [DEMO_NOTE],
    method: "pickup",
    refundWindowMin: 0,
  },
];

export const KIND_LABEL: Record<RewardKind, string> = {
  coupon: "餐廳優惠券",
  discount: "限時折扣",
  "partner-event": "合作兌換活動",
  souvenir: "紀念收藏品",
};

export function findReward(id: string): RewardDef | undefined {
  return DEMO_REWARDS.find((r) => r.id === id);
}

export function findMerchant(id: string): Merchant | undefined {
  return DEMO_MERCHANTS.find((m) => m.id === id);
}

/** 設定檢查：回傳錯誤清單（空 = 合法）。單元測試與管理者修改後都可以跑。 */
export function validateCatalog(
  rewards: readonly RewardDef[] = DEMO_REWARDS,
  merchants: readonly Merchant[] = DEMO_MERCHANTS,
): string[] {
  const errs: string[] = [];
  const ids = new Set<string>();
  for (const m of merchants) {
    if (!m.name.includes("示範")) errs.push(`店家 ${m.id} 的名稱必須標示「示範」（真實店家上線前請先替換）`);
    if (!/^\d{4}$/.test(m.demoPin)) errs.push(`店家 ${m.id} 的示範 PIN 必須是 4 位數字`);
    if (m.outlets.length === 0) errs.push(`店家 ${m.id} 至少要有一間門市`);
  }
  for (const r of rewards) {
    const p = `獎勵 ${r.id}`;
    if (ids.has(r.id)) errs.push(`${p} 編號重複`);
    ids.add(r.id);
    const m = merchants.find((x) => x.id === r.merchantId);
    if (!m) errs.push(`${p} 的店家 ${r.merchantId} 不存在`);
    else for (const o of r.outlets) if (!m.outlets.includes(o)) errs.push(`${p} 的門市「${o}」不屬於店家 ${m.id}`);
    if (!r.name.trim()) errs.push(`${p} 缺少名稱`);
    if (!r.description.trim()) errs.push(`${p} 缺少說明`);
    if (!Number.isInteger(r.cost) || r.cost <= 0) errs.push(`${p} 點數必須是正整數`);
    if (!Number.isInteger(r.supply) || r.supply < 0) errs.push(`${p} 供給量必須是 ≥0 的整數`);
    if (!Number.isInteger(r.perUserLimit) || r.perUserLimit < 1) errs.push(`${p} 每人限量必須 ≥1`);
    if (!(r.eventEnd > r.eventStart)) errs.push(`${p} 活動結束必須晚於開始`);
    if (!Number.isInteger(r.validDays) || r.validDays < 1) errs.push(`${p} 有效天數必須 ≥1`);
    if (!Number.isInteger(r.refundWindowMin) || r.refundWindowMin < 0) errs.push(`${p} 退點時限不合法`);
    if (r.kind === "souvenir" && r.method !== "pickup") errs.push(`${p} 紀念品的兌換方式必須是 pickup（沒有物流，不提供寄送）`);
    if (r.kind !== "souvenir" && r.method === "pickup") errs.push(`${p} 只有紀念品可以用 pickup`);
    if (!r.restrictions.some((s) => s.includes("示範")))
      errs.push(`${p} 的使用限制必須包含「示範」聲明（真實優惠上線前請先移除並串接後端）`);
  }
  return errs;
}

export { DAY };

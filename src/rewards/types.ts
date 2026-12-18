/** 任務與獎勵系統的資料型別。獎勵資料存在獨立資料庫 food-dex-rewards，不動食物資料庫。 */

export type RewardsErrorCode =
  | "DB_UNAVAILABLE"
  | "DB_QUOTA"
  | "DB_FAILED"
  | "INVALID"
  | "NOT_FOUND"
  | "NOT_COMPLETE"
  | "ALREADY_CLAIMED"
  | "CLAIM_EXPIRED"
  | "INSUFFICIENT_POINTS"
  | "OUT_OF_STOCK"
  | "LIMIT_REACHED"
  | "EVENT_NOT_STARTED"
  | "EVENT_ENDED"
  | "ALREADY_USED"
  | "VOUCHER_EXPIRED"
  | "WRONG_MERCHANT"
  | "UNAUTHORIZED"
  | "BAD_STATE"
  | "NOT_REFUNDABLE"
  | "DEMO_DISABLED";

export class RewardsError extends Error {
  constructor(
    public code: RewardsErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "RewardsError";
  }
}

// ───────── 事件（由食物收藏衍生，建立後不可變） ─────────

export type InvalidReason = "coverage" | "dup-image" | "dup-name-place-day" | "daily-cap";

export interface EventRec {
  /** 對應的食物 id（主鍵；同一筆食物只會有一個事件，重送不會重複計） */
  foodId: string;
  /** 事件被記錄的時間（有效時間，已套用時鐘防護） */
  at: number;
  /** 台北時間日期 YYYY-MM-DD */
  dayKey: string;
  /** 名稱的雜湊（不存明文，刪除食物後不留下名稱） */
  nameKey: string;
  /** 原圖位元組的 SHA-256（重複照片偵測用，不存圖片） */
  imageHash: string;
  /** 座標，四捨五入到小數 4 位（約 11 m） */
  lat: number;
  lng: number;
  accuracy: number | null;
  source: "gps" | "manual";
  /** 去背主體占比；舊資料沒有則為 null */
  coverage: number | null;
  valid: boolean;
  invalidReason: InvalidReason | null;
  /** 這個名稱是否為「第一次出現的有效名稱」 */
  newName: boolean;
  /** 是否為精度足夠的 GPS 位置（可用於「不同地點」判定） */
  gpsOk: boolean;
  /** 由既有收藏回填（不是即時記錄） */
  legacy: boolean;
  /** 食物被刪除的時間；刪除不會改變 valid、進度或已發獎勵 */
  deletedAt?: number;
}

// ───────── 點數流水帳 ─────────

export type LedgerType = "earn" | "spend" | "refund" | "adjust";

export interface LedgerEntry {
  /** 單調遞增序號（主鍵） */
  seq: number;
  at: number;
  type: LedgerType;
  /** 帶正負號：earn/refund > 0，spend < 0，adjust 可正可負 */
  amount: number;
  /** 機器可讀的原因代碼 */
  reason: "quest" | "achievement" | "vote" | "redeem" | "refund" | "demo-grant" | "adjust";
  /** 給人看的說明 */
  label: string;
  ref: string | null;
  /** 冪等鍵（唯一索引）：同一件事不會入帳兩次 */
  idem: string;
  balanceAfter: number;
}

export interface AchievementRec {
  id: string;
  unlockedAt: number;
  reward: number;
}

// ───────── 兌換 ─────────

export type RewardKind = "coupon" | "discount" | "partner-event" | "souvenir";

/** 票券狀態（存放值）；過期是依有效期限「推導」的，不寫入資料庫。 */
export type VoucherStatus = "issued" | "used" | "redeemed" | "ready" | "done" | "refunded";
export type VoucherView = VoucherStatus | "expired";

export interface RedemptionRec {
  id: string;
  rewardId: string;
  kind: RewardKind;
  /** 兌換當下的快照，之後目錄調整也不影響這張票券 */
  name: string;
  merchantId: string;
  merchantName: string;
  outlets: string[];
  restrictions: string[];
  cost: number;
  code: string;
  status: VoucherStatus;
  createdAt: number;
  validUntil: number;
  refundableUntil: number;
  usedAt?: number;
  readyAt?: number;
  doneAt?: number;
  refundedAt?: number;
}

export interface MetaRec {
  key: string;
  value: number | string;
}

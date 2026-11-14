import { advanceClock, tick } from "./clock";
import { findMerchant, findReward, type RewardDef } from "./catalog";
import { appendLedger, getBalanceTx } from "./ledger";
import { fault, txn } from "./rdb";
import { DAY } from "./time";
import { RewardsError, type RedemptionRec, type VoucherStatus, type VoucherView } from "./types";

// ───────── 純函式：狀態與可兌換性 ─────────

/** 這些狀態的票券還「占用」庫存與每人限量；已退點的不占用。 */
const isActive = (r: RedemptionRec) => r.status !== "refunded";

export function activeCount(redemptions: readonly RedemptionRec[], rewardId: string): number {
  return redemptions.filter((r) => r.rewardId === rewardId && isActive(r)).length;
}

export type Availability =
  | "ok"
  | "not-started"
  | "ended"
  | "sold-out"
  | "limit-reached"
  | "insufficient";

export function availability(def: RewardDef, redemptions: readonly RedemptionRec[], balance: number, now: number): Availability {
  if (now > def.eventEnd) return "ended";
  if (now < def.eventStart) return "not-started";
  const n = activeCount(redemptions, def.id);
  if (n >= def.supply) return "sold-out";
  const mine = redemptions.filter((r) => r.rewardId === def.id && isActive(r)).length;
  if (mine >= def.perUserLimit) return "limit-reached";
  if (balance < def.cost) return "insufficient";
  return "ok";
}

export function remainingStock(def: RewardDef, redemptions: readonly RedemptionRec[]): number {
  return Math.max(0, def.supply - activeCount(redemptions, def.id));
}

export const AVAILABILITY_TEXT: Record<Availability, string> = {
  ok: "可兌換",
  "not-started": "活動尚未開始",
  ended: "活動已結束",
  "sold-out": "已兌換完畢",
  "limit-reached": "已達個人兌換上限",
  insufficient: "點數不足",
};

/** 過期是依有效期限推導的，不寫入資料庫。 */
export function voucherView(r: RedemptionRec, now: number): VoucherView {
  if ((r.status === "issued" || r.status === "redeemed" || r.status === "ready") && now > r.validUntil)
    return "expired";
  return r.status;
}

export const VOUCHER_TEXT: Record<VoucherView, string> = {
  issued: "未使用",
  used: "已使用",
  expired: "已過期",
  refunded: "已退點",
  redeemed: "已兌換",
  ready: "待領取",
  done: "已完成",
};

// ───────── 兌換碼 ─────────

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 字，去掉容易混淆的 I/O/0/1

export function randomCode(): string {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  const c = [...b].map((x) => ALPHABET[x % 32]).join("");
  return `DEMO-${c.slice(0, 4)}-${c.slice(4)}`;
}

/** 容忍大小寫、空白、少打連字號。 */
export function normalizeCode(raw: string): string | null {
  const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^DEMO[A-Z0-9]{8}$/.test(s)) return null;
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

export const qrPayload = (code: string) => `foodmon-demo://voucher?code=${code}`;

// ───────── 兌換（扣點＋扣庫存＋發票券：同一個交易） ─────────

export interface RedeemResult {
  redemption: RedemptionRec;
  balance: number;
  /** true = 同一次送出（相同 requestId）已處理過，沒有再扣一次點 */
  duplicate: boolean;
}

/**
 * requestId 由畫面在「開啟確認視窗」時產生一次。連點兩下、重送，都會用同一個 requestId，
 * 因此只會扣一次點、只發一張票券。
 */
export async function redeem(rewardId: string, requestId: string): Promise<RedeemResult> {
  if (!/^[A-Za-z0-9-]{8,64}$/.test(requestId)) throw new RewardsError("INVALID", "兌換請求編號不正確");
  const def = findReward(rewardId);
  if (!def) throw new RewardsError("NOT_FOUND", "找不到這個獎勵");
  const id = `r_${requestId}`;

  await advanceClock();
  return txn(["redemptions", "ledger", "meta"], "readwrite", async (tx) => {
    const dup = await tx.redemptions.get<RedemptionRec>(id);
    if (dup) return { redemption: dup, balance: await getBalanceTx(tx), duplicate: true };

    const eff = await tick(tx);
    if (eff > def.eventEnd) throw new RewardsError("EVENT_ENDED", "活動已結束");
    if (eff < def.eventStart) throw new RewardsError("EVENT_NOT_STARTED", "活動尚未開始");

    const all = await tx.redemptions.getAll<RedemptionRec>();
    const n = activeCount(all, def.id);
    if (n >= def.supply) throw new RewardsError("OUT_OF_STOCK", "已兌換完畢");
    if (n >= def.perUserLimit) throw new RewardsError("LIMIT_REACHED", "已達個人兌換上限");

    let code = randomCode();
    for (let i = 0; i < 5 && (await tx.redemptions.getByIndex("code", code)); i++) code = randomCode();

    // ── 以下三步在同一個交易：任何一步失敗，扣點與票券都會一起回滾 ──
    await appendLedger(
      tx,
      {
        type: "spend",
        amount: -def.cost,
        reason: "redeem",
        label: `兌換：${def.name}`,
        ref: id,
        idem: `redeem:${id}`,
      },
      eff,
    );
    fault("redeem:after-spend");
    const merchant = findMerchant(def.merchantId);
    const rec: RedemptionRec = {
      id,
      rewardId: def.id,
      kind: def.kind,
      name: def.name,
      merchantId: def.merchantId,
      merchantName: merchant?.name ?? def.merchantId,
      outlets: [...def.outlets],
      restrictions: [...def.restrictions],
      cost: def.cost,
      code,
      status: def.kind === "souvenir" ? "redeemed" : "issued",
      createdAt: eff,
      validUntil: eff + def.validDays * DAY,
      refundableUntil: eff + def.refundWindowMin * 60_000,
    };
    await tx.redemptions.add(rec);
    fault("redeem:after-issue");
    return { redemption: rec, balance: await getBalanceTx(tx), duplicate: false };
  });
}

// ───────── 取消並退點 ─────────

export async function cancelRedemption(id: string): Promise<{ redemption: RedemptionRec; balance: number }> {
  await advanceClock();
  return txn(["redemptions", "ledger", "meta"], "readwrite", async (tx) => {
    const rec = await tx.redemptions.get<RedemptionRec>(id);
    if (!rec) throw new RewardsError("NOT_FOUND", "找不到這張票券");
    const eff = await tick(tx);
    if (rec.status === "refunded") throw new RewardsError("BAD_STATE", "這張票券已退點");
    if (rec.status === "used" || rec.status === "done") throw new RewardsError("ALREADY_USED", "已使用的票券不能退點");
    if (rec.status === "ready") throw new RewardsError("NOT_REFUNDABLE", "商品已備妥，無法取消");
    if (eff > rec.validUntil) throw new RewardsError("VOUCHER_EXPIRED", "票券已過期，不退點");
    if (eff > rec.refundableUntil) throw new RewardsError("NOT_REFUNDABLE", "已超過可取消的時間");
    await appendLedger(
      tx,
      {
        type: "refund",
        amount: rec.cost,
        reason: "refund",
        label: `退點：${rec.name}`,
        ref: rec.id,
        idem: `refund:${rec.id}`,
      },
      eff,
    );
    fault("cancel:after-refund");
    const next: RedemptionRec = { ...rec, status: "refunded", refundedAt: eff };
    await tx.redemptions.put(next);
    return { redemption: next, balance: await getBalanceTx(tx) };
  });
}

// ───────── 示範合作店家：核銷／備貨／領取 ─────────

function authMerchant(merchantId: string, pin: string) {
  const m = findMerchant(merchantId);
  if (!m || m.demoPin !== pin) throw new RewardsError("UNAUTHORIZED", "店家或 PIN 不正確");
}

type MerchantOp = "use" | "ready" | "pickup";

async function merchantTransition(
  op: MerchantOp,
  rawCode: string,
  merchantId: string,
  pin: string,
): Promise<RedemptionRec> {
  authMerchant(merchantId, pin);
  const code = normalizeCode(rawCode);
  if (!code) throw new RewardsError("INVALID", "代碼格式不正確（示範代碼以 DEMO- 開頭）");
  await advanceClock();
  return txn(["redemptions", "meta"], "readwrite", async (tx) => {
    const rec = await tx.redemptions.getByIndex<RedemptionRec>("code", code);
    if (!rec) throw new RewardsError("NOT_FOUND", "查無此代碼");
    if (rec.merchantId !== merchantId) throw new RewardsError("WRONG_MERCHANT", "這張票券不屬於這間店家");
    const eff = await tick(tx);
    const souvenir = rec.kind === "souvenir";
    if (op === "use" && souvenir) throw new RewardsError("BAD_STATE", "紀念品請走「備妥／領取」流程");
    if (op !== "use" && !souvenir) throw new RewardsError("BAD_STATE", "這是優惠券，請用「核銷」");

    if (rec.status === "refunded") throw new RewardsError("BAD_STATE", "這張票券已退點作廢");
    if (rec.status === "used" || rec.status === "done") throw new RewardsError("ALREADY_USED", "這張票券已經使用過了");
    if (eff > rec.validUntil) throw new RewardsError("VOUCHER_EXPIRED", "票券已過期");

    let next: RedemptionRec;
    if (op === "use") {
      next = { ...rec, status: "used", usedAt: eff };
    } else if (op === "ready") {
      if (rec.status !== "redeemed") throw new RewardsError("BAD_STATE", "商品已經是待領取狀態");
      next = { ...rec, status: "ready", readyAt: eff };
    } else {
      if (rec.status !== "ready") throw new RewardsError("BAD_STATE", "商品尚未備妥，請先按「備妥待領取」");
      next = { ...rec, status: "done", doneAt: eff };
    }
    fault(`merchant:${op}:before-put`);
    await tx.redemptions.put(next);
    return next;
  });
}

export const merchantUse = (code: string, merchantId: string, pin: string) =>
  merchantTransition("use", code, merchantId, pin);
export const merchantMarkReady = (code: string, merchantId: string, pin: string) =>
  merchantTransition("ready", code, merchantId, pin);
export const merchantCompletePickup = (code: string, merchantId: string, pin: string) =>
  merchantTransition("pickup", code, merchantId, pin);

/** 唯讀查詢（示範核銷台在動作前先顯示這張票券是什麼）。 */
export async function lookupVoucher(rawCode: string): Promise<RedemptionRec | null> {
  const code = normalizeCode(rawCode);
  if (!code) return null;
  return txn(["redemptions"], "readonly", async (tx) => (await tx.redemptions.getByIndex<RedemptionRec>("code", code)) ?? null);
}

export type { VoucherStatus };

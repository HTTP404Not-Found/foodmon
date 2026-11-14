import { fault, type Tx } from "./rdb";
import { RewardsError, type LedgerEntry, type LedgerType } from "./types";

export interface LedgerInput {
  type: LedgerType;
  amount: number;
  reason: LedgerEntry["reason"];
  label: string;
  ref?: string | null;
  /** 冪等鍵：同一個鍵只能入帳一次 */
  idem: string;
}

export async function getBalanceTx(tx: Tx): Promise<number> {
  const last = await tx.ledger.last<LedgerEntry>();
  return last?.balanceAfter ?? 0;
}

/**
 * 在呼叫端的交易內新增一筆流水帳。
 * - 餘額 = 上一筆的 balanceAfter + amount，若會變成負數 → INSUFFICIENT_POINTS
 * - idem 重複 → ALREADY_CLAIMED（整個交易由呼叫端決定如何處理）
 */
export async function appendLedger(tx: Tx, input: LedgerInput, at: number): Promise<LedgerEntry> {
  const { type, amount } = input;
  if (!Number.isInteger(amount) || amount === 0) throw new RewardsError("INVALID", "點數必須是非零整數");
  if ((type === "earn" || type === "refund") && amount < 0) throw new RewardsError("INVALID", "入帳點數必須為正");
  if (type === "spend" && amount > 0) throw new RewardsError("INVALID", "扣點必須為負");
  if (!input.idem) throw new RewardsError("INVALID", "缺少冪等鍵");

  if (await tx.ledger.getByIndex<LedgerEntry>("idem", input.idem))
    throw new RewardsError("ALREADY_CLAIMED", "這筆點數已入帳過，不會重複發放");

  const last = await tx.ledger.last<LedgerEntry>();
  const balanceAfter = (last?.balanceAfter ?? 0) + amount;
  if (balanceAfter < 0) throw new RewardsError("INSUFFICIENT_POINTS", "點數不足");

  const entry: LedgerEntry = {
    seq: (last?.seq ?? 0) + 1,
    at,
    type,
    amount,
    reason: input.reason,
    label: input.label,
    ref: input.ref ?? null,
    idem: input.idem,
    balanceAfter,
  };
  fault(`ledger:before-add:${input.idem}`);
  await tx.ledger.add(entry);
  fault(`ledger:after-add:${input.idem}`);
  return entry;
}

export interface LedgerCheck {
  ok: boolean;
  count: number;
  balance: number;
  errors: string[];
}

/** 對帳：序號連續、每筆 balanceAfter = 前一筆 + amount、從不為負、冪等鍵不重複。 */
export function verifyLedger(entries: readonly LedgerEntry[]): LedgerCheck {
  const errors: string[] = [];
  const sorted = [...entries].sort((a, b) => a.seq - b.seq);
  const seen = new Set<string>();
  let bal = 0;
  sorted.forEach((e, i) => {
    if (e.seq !== i + 1) errors.push(`序號不連續：預期 ${i + 1}，實際 ${e.seq}`);
    bal += e.amount;
    if (e.balanceAfter !== bal) errors.push(`#${e.seq} 餘額不符：帳上 ${e.balanceAfter}，累計 ${bal}`);
    if (bal < 0) errors.push(`#${e.seq} 餘額為負`);
    if (seen.has(e.idem)) errors.push(`#${e.seq} 冪等鍵重複：${e.idem}`);
    seen.add(e.idem);
    if (e.type === "earn" && e.amount <= 0) errors.push(`#${e.seq} earn 金額不正確`);
    if (e.type === "spend" && e.amount >= 0) errors.push(`#${e.seq} spend 金額不正確`);
  });
  return { ok: errors.length === 0, count: sorted.length, balance: bal, errors };
}

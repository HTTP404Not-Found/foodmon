import { advanceClock, resetClockGuard, tick } from "./clock";
import { RULES } from "./config";
import { appendLedger, getBalanceTx } from "./ledger";
import { STORES, txn } from "./rdb";
import { RewardsError } from "./types";

/** 示範／管理用工具。RULES.demoTools 關閉時全部拒絕（正式版應關閉，改由後端處理）。 */

function assertDemo() {
  if (!RULES.demoTools) throw new RewardsError("DEMO_DISABLED", "示範工具已關閉");
}

/**
 * 手動調整點數（流水帳 type=adjust，原因會寫進帳本）。
 * nonce 讓同一次操作重送不會入帳兩次；不同次操作要用不同 nonce。
 * 扣到負數會被擋下（INSUFFICIENT_POINTS），餘額永遠不為負。
 */
export async function adjustPoints(amount: number, label: string, nonce: string): Promise<number> {
  assertDemo();
  await advanceClock();
  return txn(["ledger", "meta"], "readwrite", async (tx) => {
    const eff = await tick(tx);
    await appendLedger(
      tx,
      { type: "adjust", amount, reason: amount > 0 && label.startsWith("示範") ? "demo-grant" : "adjust", label, idem: `adjust:${nonce}` },
      eff,
    );
    return getBalanceTx(tx);
  });
}

export const grantDemoPoints = (nonce: string) => adjustPoints(RULES.demoGrantPoints, "示範：測試用點數", nonce);

/** 清空所有獎勵資料（不影響食物收藏）。 */
export async function resetRewardsData(): Promise<void> {
  assertDemo();
  await txn(STORES, "readwrite", async (tx) => {
    for (const s of STORES) await tx[s].clear();
  });
}

export async function resetClock(): Promise<void> {
  assertDemo();
  await resetClockGuard();
}

import { advanceClock, tick } from "./clock";
import { MONTHLY_VOTE } from "./config";
import { appendLedger } from "./ledger";
import { txn } from "./rdb";
import { dayKeyOf } from "./time";
import { RewardsError, type LedgerEntry } from "./types";
import { notifyRewardsChanged } from "./useRewards";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const voteIdem = (monthKey: string) => `vote:${monthKey}`;

/**
 * 每月第一次投票的點數。冪等：同一個月份不論呼叫幾次（改票、重新整理後補發）都只入帳一次。
 * 回傳新入帳的那一筆；已經發過則回傳 null。
 * 未來的月份不給（用時鐘防護後的有效時間判斷，把時鐘調回去也不能領下個月的）。
 */
export async function claimVotePoints(monthKey: string): Promise<LedgerEntry | null> {
  if (!MONTH_RE.test(monthKey)) throw new RewardsError("INVALID", "月份格式不正確");
  await advanceClock();
  const entry = await txn(["ledger", "meta"], "readwrite", async (tx) => {
    const eff = await tick(tx);
    if (monthKey > dayKeyOf(eff).slice(0, 7)) throw new RewardsError("INVALID", "這個月份還沒開始");
    try {
      return await appendLedger(
        tx,
        { type: "earn", amount: MONTHLY_VOTE.reward, reason: "vote", label: `每月美食票選（${monthKey}）`, ref: monthKey, idem: voteIdem(monthKey) },
        eff,
      );
    } catch (e) {
      if (e instanceof RewardsError && e.code === "ALREADY_CLAIMED") return null;
      throw e;
    }
  });
  if (entry) notifyRewardsChanged();
  return entry;
}

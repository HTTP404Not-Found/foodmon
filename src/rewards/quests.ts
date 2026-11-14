import { evaluateAchievementsTx } from "./achievements";
import { advanceClock, tick } from "./clock";
import { QUESTS, RULES, type QuestDef } from "./config";
import { appendLedger, getBalanceTx } from "./ledger";
import { txn } from "./rdb";
import { dayStats, type DayStats } from "./stats";
import { addDays, dayKeyOf, dayStartMs } from "./time";
import { RewardsError, type AchievementRec, type EventRec, type LedgerEntry } from "./types";

/**
 * progress   進行中
 * claimable  已完成、可領取
 * claimed    已領取
 * missed     已過領取期限（未完成，或完成後沒領）
 */
export type QuestState = "progress" | "claimable" | "claimed" | "missed";

export interface QuestStatus {
  def: QuestDef;
  dayKey: string;
  current: number;
  progress: number;
  done: boolean;
  state: QuestState;
  /** 最後可領取的時間（隔日結束，台北時間） */
  claimUntil: number;
}

export const questIdem = (dayKey: string, questId: string) => `quest:${dayKey}:${questId}`;

function valueOf(def: QuestDef, s: DayStats): number {
  return s[def.metric];
}

/** 領取期限的最後一天（含）：任務日 + 寬限天數。 */
export function lastClaimDay(dayKey: string): string {
  return addDays(dayKey, RULES.claimGraceDays);
}

export function questStatuses(
  events: readonly EventRec[],
  claimedIdems: ReadonlySet<string>,
  today: string,
  dayKey: string,
): QuestStatus[] {
  const stats = dayStats(events, dayKey);
  const lastDay = lastClaimDay(dayKey);
  const windowOpen = today >= dayKey && today <= lastDay;
  return QUESTS.map((def) => {
    const current = valueOf(def, stats);
    const done = current >= def.target;
    const claimed = claimedIdems.has(questIdem(dayKey, def.id));
    let state: QuestState;
    if (claimed) state = "claimed";
    else if (!windowOpen && today > lastDay) state = "missed";
    else state = done ? "claimable" : "progress";
    return {
      def,
      dayKey,
      current,
      progress: Math.min(current, def.target),
      done,
      state,
      claimUntil: dayStartMs(addDays(lastDay, 1)),
    };
  });
}

export interface ClaimResult {
  entry: LedgerEntry;
  balance: number;
  unlocked: AchievementRec[];
}

/**
 * 領取任務獎勵。所有判斷都在同一個交易內、以資料庫事件重新計算：
 * 進度不由畫面傳入；同一任務＋同一天只能領一次（冪等鍵）；超過寬限期不可領。
 */
export async function claimQuest(questId: string, dayKey: string): Promise<ClaimResult> {
  const def = QUESTS.find((q) => q.id === questId);
  if (!def || !/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) throw new RewardsError("INVALID", "找不到這個任務");
  await advanceClock(); // 先獨立提交時鐘推進：就算這次領取失敗，時鐘防護也不會被回滾
  return txn(["events", "ledger", "achievements", "meta"], "readwrite", async (tx) => {
    const eff = await tick(tx);
    const today = dayKeyOf(eff);
    if (dayKey > today) throw new RewardsError("INVALID", "這個任務還沒開始");
    if (today > lastClaimDay(dayKey)) throw new RewardsError("CLAIM_EXPIRED", "已超過領取期限");
    const events = await tx.events.getAll<EventRec>();
    if (valueOf(def, dayStats(events, dayKey)) < def.target)
      throw new RewardsError("NOT_COMPLETE", "任務尚未完成");
    const entry = await appendLedger(
      tx,
      {
        type: "earn",
        amount: def.reward,
        reason: "quest",
        label: `每日任務：${def.title}（${dayKey}）`,
        ref: `${dayKey}/${def.id}`,
        idem: questIdem(dayKey, def.id),
      },
      eff,
    );
    const unlocked = await evaluateAchievementsTx(tx, eff);
    return { entry, balance: await getBalanceTx(tx), unlocked };
  });
}

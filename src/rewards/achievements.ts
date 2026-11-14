import { ACHIEVEMENTS, type AchievementDef } from "./config";
import { appendLedger } from "./ledger";
import { fault, txn, type Tx } from "./rdb";
import { advanceClock, tick } from "./clock";
import { totalStats, type TotalStats } from "./stats";
import type { AchievementRec, EventRec, LedgerEntry } from "./types";

export interface AchievementStatus {
  def: AchievementDef;
  current: number;
  /** 顯示用進度（不超過目標） */
  progress: number;
  unlocked: boolean;
  unlockedAt: number | null;
}

export type ProgressInputs = TotalStats & { questClaims: number };

export function metricOf(def: AchievementDef, s: ProgressInputs): number {
  return s[def.metric];
}

export function achievementStatuses(
  stats: ProgressInputs,
  unlocked: ReadonlyMap<string, AchievementRec>,
): AchievementStatus[] {
  return ACHIEVEMENTS.map((def) => {
    const rec = unlocked.get(def.id);
    const current = metricOf(def, stats);
    return {
      def,
      current,
      progress: Math.min(current, def.target),
      unlocked: !!rec,
      unlockedAt: rec?.unlockedAt ?? null,
    };
  });
}

export function questClaimCount(ledger: readonly LedgerEntry[]): number {
  return ledger.filter((e) => e.reason === "quest").length;
}

/**
 * 在呼叫端的交易內評估成就並自動發放。
 * 每個成就以「ach:<id>」作冪等鍵，已解鎖者不會再發；回傳這次新解鎖的成就。
 */
export async function evaluateAchievementsTx(tx: Tx, eff: number): Promise<AchievementRec[]> {
  const events = await tx.events.getAll<EventRec>();
  const ledger = await tx.ledger.getAll<LedgerEntry>();
  const have = new Map((await tx.achievements.getAll<AchievementRec>()).map((a) => [a.id, a]));
  const stats: ProgressInputs = { ...totalStats(events), questClaims: questClaimCount(ledger) };
  const out: AchievementRec[] = [];
  for (const def of ACHIEVEMENTS) {
    if (have.has(def.id) || metricOf(def, stats) < def.target) continue;
    await appendLedger(
      tx,
      {
        type: "earn",
        amount: def.reward,
        reason: "achievement",
        label: `成就：${def.title}`,
        ref: def.id,
        idem: `ach:${def.id}`,
      },
      eff,
    );
    const rec: AchievementRec = { id: def.id, unlockedAt: eff, reward: def.reward };
    fault(`achievement:before-put:${def.id}`);
    await tx.achievements.add(rec);
    out.push(rec);
  }
  return out;
}

/** 獨立評估（收藏之後、App 啟動時呼叫）；可重複呼叫，不會重複發放。 */
export async function evaluateAchievements(): Promise<AchievementRec[]> {
  await advanceClock();
  return txn(["events", "ledger", "achievements", "meta"], "readwrite", async (tx) =>
    evaluateAchievementsTx(tx, await tick(tx)),
  );
}

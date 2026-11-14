import {
  achievementStatuses,
  questClaimCount,
  type AchievementStatus,
  type ProgressInputs,
} from "./achievements";
import { advanceClock } from "./clock";
import { DEMO_REWARDS, findMerchant, type Merchant, type RewardDef } from "./catalog";
import { RULES } from "./config";
import { verifyLedger, type LedgerCheck } from "./ledger";
import { txn } from "./rdb";
import { availability, remainingStock, voucherView, type Availability } from "./redeem";
import { questIdem, questStatuses, type QuestStatus } from "./quests";
import { currentStreak, totalStats } from "./stats";
import { addDays, dayKeyOf, nextResetMs } from "./time";
import type { AchievementRec, EventRec, InvalidReason, LedgerEntry, RedemptionRec, VoucherView } from "./types";

export interface RewardView {
  def: RewardDef;
  merchant: Merchant | undefined;
  remaining: number;
  availability: Availability;
}

export interface RedemptionView extends RedemptionRec {
  view: VoucherView;
}

export interface Snapshot {
  now: number;
  today: string;
  resetAt: number;
  /** 裝置時間被調回的毫秒數（> 門檻才需要提醒） */
  clockSkewMs: number;
  clockSkewWarn: boolean;
  balance: number;
  todayQuests: QuestStatus[];
  yesterdayQuests: QuestStatus[];
  /** 今天＋昨天可領取的任務數（導覽列徽章用） */
  claimableCount: number;
  /** 今天有哪些收藏沒計入、原因為何 */
  todayNotCounted: { reason: InvalidReason; count: number }[];
  achievements: AchievementStatus[];
  stats: ProgressInputs & { currentStreak: number };
  rewards: RewardView[];
  redemptions: RedemptionView[];
  ledger: LedgerEntry[];
  ledgerCheck: LedgerCheck;
  eventCount: number;
}

export async function loadSnapshot(): Promise<Snapshot> {
  const { now, skewMs } = await advanceClock();
  const data = await txn(["events", "ledger", "achievements", "redemptions", "meta"], "readonly", async (tx) => ({
    events: await tx.events.getAll<EventRec>(),
    ledger: await tx.ledger.getAll<LedgerEntry>(),
    achievements: await tx.achievements.getAll<AchievementRec>(),
    redemptions: await tx.redemptions.getAll<RedemptionRec>(),
  }));
  const { events, redemptions } = data;
  const ledger = [...data.ledger].sort((a, b) => b.seq - a.seq);
  const balance = ledger[0]?.balanceAfter ?? 0;
  const today = dayKeyOf(now);
  const yesterday = addDays(today, -1);
  const claimed = new Set(ledger.filter((e) => e.reason === "quest").map((e) => e.idem));
  const todayQuests = questStatuses(events, claimed, today, today);
  const yesterdayQuests = questStatuses(events, claimed, today, yesterday);
  const totals = totalStats(events);
  const stats: Snapshot["stats"] = {
    ...totals,
    questClaims: questClaimCount(ledger),
    currentStreak: currentStreak(events, today),
  };
  const notCounted = new Map<InvalidReason, number>();
  for (const e of events)
    if (e.dayKey === today && e.invalidReason) notCounted.set(e.invalidReason, (notCounted.get(e.invalidReason) ?? 0) + 1);

  return {
    now,
    today,
    resetAt: nextResetMs(now),
    clockSkewMs: skewMs,
    clockSkewWarn: skewMs > RULES.clockSkewWarnMs,
    balance,
    todayQuests,
    yesterdayQuests,
    claimableCount: [...todayQuests, ...yesterdayQuests].filter((q) => q.state === "claimable").length,
    todayNotCounted: [...notCounted].map(([reason, count]) => ({ reason, count })),
    achievements: achievementStatuses(stats, new Map(data.achievements.map((a) => [a.id, a]))),
    stats,
    rewards: DEMO_REWARDS.map((def) => ({
      def,
      merchant: findMerchant(def.merchantId),
      remaining: remainingStock(def, redemptions),
      availability: availability(def, redemptions, balance, now),
    })),
    redemptions: [...redemptions]
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => ({ ...r, view: voucherView(r, now) })),
    ledger,
    ledgerCheck: verifyLedger(data.ledger),
    eventCount: events.length,
  };
}

export { questIdem };

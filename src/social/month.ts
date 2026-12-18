import { MONTHLY_VOTE } from "../rewards/config";
import { DAY, dayKeyOf, taipeiToMs } from "../rewards/time";

/**
 * 每月票選的月份規則（純函式）。月份一律用台北時間，和每日任務同一套時區。
 *  - 當月：可以投、可以改，到月底 23:59:59 為止。
 *  - 上個月：下個月的前 7 天，還沒投的人可以補投（投過的就鎖定）。
 *  - 更早的月份：鎖定，只能回顧。
 */

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export const monthKeyOf = (ms: number) => dayKeyOf(ms).slice(0, 7);

/** 該月 1 日 00:00（台北時間）的毫秒 */
export const monthStartMs = (key: string) => taipeiToMs(`${key}-01`);

export function addMonths(key: string, n: number): string {
  const [y, m] = key.split("-").map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

/** 該月結束（下個月 1 日 00:00）的毫秒 */
export const monthEndMs = (key: string) => monthStartMs(addMonths(key, 1));

export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${y} 年 ${m} 月`;
}
export const monthShort = (key: string) => `${Number(key.slice(5))} 月`;

export type VoteWindowState = "open" | "grace" | "locked" | "future";

export interface VoteWindow {
  state: VoteWindowState;
  /** 可以投票的最後時刻（不含）；鎖定或未來的月份為 null */
  deadline: number | null;
}

export function voteWindow(key: string, now: number): VoteWindow {
  const cur = monthKeyOf(now);
  if (key === cur) return { state: "open", deadline: monthEndMs(key) };
  if (key > cur) return { state: "future", deadline: null };
  if (key === addMonths(cur, -1)) {
    const graceEnd = monthStartMs(cur) + MONTHLY_VOTE.graceDays * DAY;
    if (now < graceEnd) return { state: "grace", deadline: graceEnd };
  }
  return { state: "locked", deadline: null };
}

/** 這個月份現在能不能投（或改）？ */
export function canVote(key: string, now: number, hasVote: boolean): boolean {
  const w = voteWindow(key, now);
  return w.state === "open" || (w.state === "grace" && !hasVote);
}

/** 截止時間的顯示：「12/31 23:59」（deadline 是下一刻的 00:00，所以減 1 分鐘顯示） */
export function deadlineText(deadline: number): string {
  const d = new Date(deadline - 60_000 + 8 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** 剩餘時間：超過一天顯示「N 天」，否則「N 小時」或「不到 1 小時」 */
export function remainText(deadline: number, now: number): string {
  const ms = deadline - now;
  if (ms <= 0) return "已截止";
  if (ms >= DAY) return `還有 ${Math.floor(ms / DAY)} 天`;
  const h = Math.floor(ms / 3_600_000);
  return h >= 1 ? `還有 ${h} 小時` : "不到 1 小時";
}

/** 是否在「每月最後 N 天」（台北時間；例如 12 月的最後 3 天＝12/29～12/31） */
export function inLastDays(now: number, n: number = MONTHLY_VOTE.promptDays): boolean {
  return now >= monthEndMs(monthKeyOf(now)) - n * DAY;
}

/**
 * 地圖要不要跳出「本月最愛」卡片：
 * 每月最後 N 天、這個月還沒選、這個月有收藏可以選、今天還沒跳過。
 */
export function shouldPrompt(o: { now: number; hasVote: boolean; candidateCount: number; lastShownDay: string | null }): boolean {
  if (o.hasVote || o.candidateCount === 0) return false;
  if (!inLastDays(o.now)) return false;
  return o.lastShownDay !== dayKeyOf(o.now);
}

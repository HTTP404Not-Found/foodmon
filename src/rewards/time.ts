import { RULES } from "./config";

const DAY_MS = 86_400_000;
const OFFSET_MS = RULES.tzOffsetMin * 60_000;

/** 毫秒時間 → 台北時間日期 YYYY-MM-DD（固定位移，不依賴裝置時區與 Intl）。 */
export function dayKeyOf(ms: number): string {
  return new Date(ms + OFFSET_MS).toISOString().slice(0, 10);
}

/** 該日期 00:00（台北時間）對應的毫秒。 */
export function dayStartMs(dayKey: string): number {
  const [y, m, d] = dayKey.split("-").map(Number);
  return Date.UTC(y, m - 1, d) - OFFSET_MS;
}

export function addDays(dayKey: string, n: number): string {
  return dayKeyOf(dayStartMs(dayKey) + n * DAY_MS + 12 * 3_600_000);
}

/** 下一次每日重置（隔天 00:00 台北時間）的毫秒。 */
export function nextResetMs(ms: number): number {
  return dayStartMs(dayKeyOf(ms)) + DAY_MS;
}

export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h} 小時 ${m} 分` : `${m} 分`;
}

/** 台北時間的「M/D HH:mm」顯示。 */
export function formatTaipei(ms: number): string {
  const d = new Date(ms + OFFSET_MS);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

export function formatTaipeiDate(ms: number): string {
  const d = new Date(ms + OFFSET_MS);
  return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}

/** 把「台北時間」的 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm 轉成毫秒（目錄設定用）。 */
export function taipeiToMs(s: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(s);
  if (!m) throw new Error(`時間格式錯誤：${s}`);
  const [, y, mo, d, h = "0", mi = "0"] = m;
  return Date.UTC(+y, +mo - 1, +d, +h, +mi) - OFFSET_MS;
}

export const DAY = DAY_MS;

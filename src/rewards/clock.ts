import type { Tx } from "./rdb";
import { openRdb, txn } from "./rdb";
import type { MetaRec } from "./types";

/**
 * 時鐘防護：有效時間 = max(裝置時間, 曾經見過的最大時間)。
 * 把裝置時間調回去不會讓已過期的任務重新開放、也不會讓已結束的活動復活。
 * 限制：這只防「往回調」。往前調（跳到明天）在純本機架構下無法與正常使用區分，
 * 正式版必須改用伺服器時間（見 docs/BACKEND-SPEC.md）。
 */

let clockFn: () => number = () => Date.now();

/** 測試用：覆寫「裝置時間」。傳 null 還原。 */
export function __setClock(fn: (() => number) | null) {
  clockFn = fn ?? (() => Date.now());
}

export function deviceNow(): number {
  return clockFn();
}

const KEY = "maxSeen";

export async function readMaxSeen(tx: Tx): Promise<number> {
  const m = await tx.meta.get<MetaRec>(KEY);
  return Number(m?.value ?? 0);
}

/** 在交易內取得有效時間，並把「見過的最大時間」往前推。 */
export async function tick(tx: Tx): Promise<number> {
  const max = await readMaxSeen(tx);
  const eff = Math.max(clockFn(), max);
  if (eff > max) await tx.meta.put({ key: KEY, value: eff } satisfies MetaRec);
  return eff;
}

/** 獨立推進時鐘（讀取畫面前呼叫）。回傳有效時間與時鐘被調回的毫秒數。 */
export async function advanceClock(): Promise<{ now: number; skewMs: number }> {
  const raw = clockFn();
  const now = await txn(["meta"], "readwrite", (tx) => tick(tx));
  return { now, skewMs: Math.max(0, now - raw) };
}

/** 示範工具：把時鐘防護重設為目前裝置時間（等同繞過防護，只在 demoTools 開啟時提供）。 */
export async function resetClockGuard(): Promise<void> {
  await txn(["meta"], "readwrite", async (tx) => {
    await tx.meta.put({ key: KEY, value: clockFn() } satisfies MetaRec);
  });
}

export { openRdb };

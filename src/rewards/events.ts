import { normalizeName } from "../store";
import type { FoodRecord } from "../types";
import { advanceClock, tick } from "./clock";
import { fault, txn } from "./rdb";
import { judge } from "./stats";
import { dayKeyOf } from "./time";
import type { EventRec } from "./types";

export async function sha256Hex(data: ArrayBuffer | string): Promise<string> {
  const buf = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  const d = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const r4 = (n: number) => Math.round(n * 1e4) / 1e4;

/** 名稱雜湊（不存明文）；全形/半形、大小寫、空白差異視為同名。 */
export async function nameKeyOf(name: string): Promise<string> {
  let n = name;
  try {
    n = normalizeName(name);
  } catch {
    /* 回填舊資料時不因驗證失敗而中斷 */
  }
  return (await sha256Hex(n.normalize("NFKC").toLowerCase())).slice(0, 16);
}

export interface RecordResult {
  event: EventRec;
  /** false = 這筆食物先前已記錄過（重送不會重複計算） */
  created: boolean;
}

/**
 * 把一筆食物收藏記成事件。
 * - 以 foodId 為主鍵：同一筆重送不會產生第二個事件。
 * - live=true：事件時間取「有效時間」（套用時鐘防護）。
 * - live=false：回填既有收藏，事件時間取食物建立時間（不晚於有效時間）。
 */
export async function recordFoodEvent(food: FoodRecord, opts: { live?: boolean } = {}): Promise<RecordResult> {
  const live = opts.live ?? true;
  const imageHash = await sha256Hex(await food.original.arrayBuffer());
  const nameKey = await nameKeyOf(food.name);
  await advanceClock();
  return txn(["events", "meta"], "readwrite", async (tx) => {
    const existing = await tx.events.get<EventRec>(food.id);
    if (existing) return { event: existing, created: false };
    const eff = await tick(tx);
    const at = live ? eff : Math.min(food.createdAt, eff);
    const prior = await tx.events.getAll<EventRec>();
    const cand = {
      dayKey: dayKeyOf(at),
      nameKey,
      imageHash,
      lat: r4(food.location.lat),
      lng: r4(food.location.lng),
      accuracy: food.location.accuracy,
      source: food.location.source,
      coverage: typeof food.coverage === "number" ? food.coverage : null,
    };
    const j = judge(cand, prior, !live);
    const event: EventRec = { foodId: food.id, at, ...cand, ...j, legacy: !live };
    fault("event:before-add");
    await tx.events.add(event);
    return { event, created: true };
  });
}

/** 食物被刪除：只記下刪除時間。不改 valid、不扣點、不撤銷成就，也不釋放重複偵測。 */
export async function markFoodDeleted(foodId: string): Promise<void> {
  await txn(["events", "meta"], "readwrite", async (tx) => {
    const ev = await tx.events.get<EventRec>(foodId);
    if (!ev || ev.deletedAt) return;
    const eff = await tick(tx);
    await tx.events.put({ ...ev, deletedAt: eff });
  });
}

export async function getAllEvents(): Promise<EventRec[]> {
  return txn(["events"], "readonly", (tx) => tx.events.getAll<EventRec>());
}

/**
 * 對齊食物資料庫與事件紀錄（App 啟動時執行，可重複執行不會重複計算）：
 * - 沒有事件的既有食物 → 回填事件（舊→新）
 * - 事件對應的食物已不存在 → 標記為已刪除
 */
export async function reconcile(foods: readonly FoodRecord[]): Promise<{ added: number; markedDeleted: number }> {
  const events = await getAllEvents();
  const known = new Set(events.map((e) => e.foodId));
  const alive = new Set(foods.map((f) => f.id));
  let added = 0;
  for (const f of [...foods].sort((a, b) => a.createdAt - b.createdAt)) {
    if (known.has(f.id)) continue;
    const r = await recordFoodEvent(f, { live: false });
    if (r.created) added++;
  }
  let markedDeleted = 0;
  for (const e of events) {
    if (!alive.has(e.foodId) && !e.deletedAt) {
      await markFoodDeleted(e.foodId);
      markedDeleted++;
    }
  }
  return { added, markedDeleted };
}

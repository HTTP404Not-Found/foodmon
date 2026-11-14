import { getState, subscribe, type StoreState } from "../store";
import { toast } from "../ui";
import type { FoodRecord } from "../types";
import { evaluateAchievements } from "./achievements";
import { ACHIEVEMENTS } from "./config";
import { markFoodDeleted, reconcile, recordFoodEvent } from "./events";
import { loadSnapshot } from "./snapshot";
import { lastSnapshot, notifyRewardsChanged } from "./useRewards";
import type { InvalidReason } from "./types";

export const INVALID_TEXT: Record<InvalidReason, string> = {
  coverage: "去背範圍異常（主體太小或幾乎整張）",
  "dup-image": "同一張照片已記錄過",
  "dup-name-place-day": "今天在同一地點已記錄過同名食物",
  "daily-cap": "今天的有效收藏已達上限",
};

/**
 * 把食物資料庫的變動同步到獎勵系統。
 * 這裡只「旁聽」食物 store 的變化，完全不改動拍照、去背、命名、定位與儲存流程；
 * 獎勵系統出錯時只會顯示提示，收藏本身一定已經存好。
 */
let queue: Promise<void> = Promise.resolve();
let bootWarned = false;
let lastAddWarnAt = 0;

function enqueue(job: () => Promise<void>, kind: "boot" | "added" | "other") {
  queue = queue.then(job).catch((e) => {
    console.warn("[rewards] 同步失敗", e);
    if (kind === "added") {
      // 這筆收藏已經存進圖鑑；只是沒記到任務／成就，下次啟動會自動補登。短時間內連續失敗只提示一次。
      const now = Date.now();
      if (now - lastAddWarnAt > 5000) {
        lastAddWarnAt = now;
        toast("收藏已儲存，但任務與獎勵暫時無法更新", "error", 4500);
      }
    } else if (kind === "boot" && !bootWarned) {
      bootWarned = true;
      toast("任務與獎勵暫時無法讀取，拍照與圖鑑功能不受影響", "error", 4500);
    }
  });
}

async function onAdded(food: FoodRecord) {
  const before = lastSnapshot() ?? (await loadSnapshot().catch(() => null));
  const { event, created } = await recordFoodEvent(food, { live: true });
  if (!created) return;
  const unlocked = await evaluateAchievements();
  const after = await loadSnapshot();
  notifyRewardsChanged();

  if (!event.valid && event.invalidReason) {
    toast(`已儲存，但不計入任務：${INVALID_TEXT[event.invalidReason]}`, "info", 4500);
  } else {
    const prev = new Map((before?.todayQuests ?? []).map((q) => [q.def.id, q.state]));
    const done = after.todayQuests.filter((q) => q.state === "claimable" && prev.get(q.def.id) !== "claimable");
    if (done.length) toast(`任務完成：${done.map((q) => q.def.title).join("、")}，到「任務」領取獎勵`, "ok", 4500);
  }
  for (const a of unlocked) {
    const def = ACHIEVEMENTS.find((x) => x.id === a.id);
    if (def) toast(`解鎖成就：${def.title}（+${a.reward} 點）`, "ok", 4500);
  }
}

async function boot(foods: readonly FoodRecord[]) {
  const r = await reconcile(foods);
  const unlocked = await evaluateAchievements();
  notifyRewardsChanged();
  if (r.added > 0 && unlocked.length > 0)
    toast(`已把既有的 ${r.added} 筆收藏計入成就：解鎖 ${unlocked.length} 個（+${unlocked.reduce((n, a) => n + a.reward, 0)} 點）`, "ok", 5000);
}

export function startRewardsSync() {
  let known: Set<string> | null = null;
  const handle = (s: StoreState) => {
    if (!s.ready || s.error) return; // 食物資料沒讀成功時不動獎勵資料（避免把事件誤標為已刪除）
    if (known === null) {
      known = new Set(s.foods.map((f) => f.id));
      const snapshot = [...s.foods];
      enqueue(() => boot(snapshot), "boot");
      return;
    }
    const ids = new Set(s.foods.map((f) => f.id));
    const added = s.foods.filter((f) => !known!.has(f.id));
    const removed = [...known].filter((id) => !ids.has(id));
    known = ids;
    for (const f of added) enqueue(() => onAdded(f), "added");
    for (const id of removed)
      enqueue(async () => {
        await markFoodDeleted(id);
        notifyRewardsChanged();
      }, "other");
  };
  subscribe(handle);
  handle(getState());
}

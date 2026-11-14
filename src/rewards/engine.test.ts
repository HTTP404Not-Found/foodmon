import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FoodRecord } from "../types";
import { evaluateAchievements } from "./achievements";
import { DEMO_REWARDS, validateCatalog, type RewardDef } from "./catalog";
import { __setClock } from "./clock";
import { ACHIEVEMENTS, QUESTS } from "./config";
import { adjustPoints, grantDemoPoints, resetRewardsData } from "./demo";
import { markFoodDeleted, reconcile, recordFoodEvent } from "./events";
import { verifyLedger } from "./ledger";
import { claimQuest } from "./quests";
import { __setFaultHook, closeRdb, deleteRdb, txn } from "./rdb";
import {
  cancelRedemption,
  merchantCompletePickup,
  merchantMarkReady,
  merchantUse,
  normalizeCode,
  redeem,
  VOUCHER_TEXT,
} from "./redeem";
import { loadSnapshot } from "./snapshot";
import { taipeiToMs as T } from "./time";
import { RewardsError, type LedgerEntry } from "./types";

// ───────── 測試輔助 ─────────

let seq = 0;
function food(o: {
  name?: string;
  lat?: number;
  lng?: number;
  accuracy?: number | null;
  source?: "gps" | "manual";
  coverage?: number;
  createdAt?: number;
  tag?: string;
} = {}): FoodRecord {
  const n = ++seq;
  return {
    id: `food-${n}`,
    name: o.name ?? `食物${n}`,
    category: "other",
    tags: [],
    note: "",
    cutout: new Blob(["c"]),
    cutoutW: 10,
    cutoutH: 10,
    original: new Blob([o.tag ?? `img-${n}`]),
    location: {
      lat: o.lat ?? 25.033,
      lng: o.lng ?? 121.5654,
      accuracy: o.accuracy === undefined ? 20 : o.accuracy,
      source: o.source ?? "gps",
      at: 0,
    },
    coverage: o.coverage ?? 0.4,
    createdAt: o.createdAt ?? Date.now(),
    updatedAt: 0,
  };
}
const north = (m: number) => 25.033 + m / 111_195;

let now = T("2026-11-15T10:00");
const setNow = (s: string) => {
  now = T(s);
};
let reqN = 0;
const rid = () => `req-${String(++reqN).padStart(6, "0")}-abcdef`;

async function ledger(): Promise<LedgerEntry[]> {
  return txn(["ledger"], "readonly", (tx) => tx.ledger.getAll<LedgerEntry>());
}
async function balance() {
  const l = await ledger();
  return l.at(-1)?.balanceAfter ?? 0;
}
async function expectCode(p: Promise<unknown>, code: string) {
  const e = await p.then(
    () => null,
    (x) => x,
  );
  expect(e, `預期 ${code} 但沒有丟錯`).toBeInstanceOf(RewardsError);
  expect((e as RewardsError).code).toBe(code);
}
let grantN = 0;
const grant = (times = 1) => (async () => {
  for (let i = 0; i < times; i++) await grantDemoPoints(`g${++grantN}`);
})();

beforeEach(async () => {
  await deleteRdb();
  __setFaultHook(null);
  now = T("2026-11-15T10:00");
  __setClock(() => now);
});
afterEach(async () => {
  __setFaultHook(null);
  __setClock(null);
  await closeRdb();
});

// ───────── 事件記錄 ─────────

describe("事件記錄", () => {
  it("有效收藏被記成事件；同一筆食物重送不會產生第二個事件", async () => {
    const f = food();
    const a = await recordFoodEvent(f);
    expect(a.created).toBe(true);
    expect(a.event.valid).toBe(true);
    expect(a.event.dayKey).toBe("2026-11-15");
    const b = await recordFoodEvent(f);
    expect(b.created).toBe(false);
    expect((await loadSnapshot()).eventCount).toBe(1);
  });
  it("事件不存名稱與圖片明文，座標四捨五入到 4 位", async () => {
    const f = food({ name: "秘密牛肉麵", lat: 25.03312345, lng: 121.56547891 });
    const { event } = await recordFoodEvent(f);
    expect(JSON.stringify(event)).not.toContain("牛肉麵");
    expect(event.nameKey).toMatch(/^[0-9a-f]{16}$/);
    expect(event.imageHash).toMatch(/^[0-9a-f]{64}$/);
    expect(event.lat).toBe(25.0331);
    expect(event.lng).toBe(121.5655);
  });
  it("同一張照片再存一次 → 無效（dup-image），不計入任務", async () => {
    await recordFoodEvent(food({ tag: "same" }));
    const r = await recordFoodEvent(food({ tag: "same", name: "別的名字", lat: north(3000) }));
    expect(r.event.valid).toBe(false);
    expect(r.event.invalidReason).toBe("dup-image");
    await expectCode(claimQuest("collect-3", "2026-11-15"), "NOT_COMPLETE");
  });
  it("同名同地同日重複 → 無效；全形/半形與大小寫視為同名", async () => {
    await recordFoodEvent(food({ name: "Beef Noodle" }));
    const r = await recordFoodEvent(food({ name: "ＢＥＥＦ　noodle", lat: north(30) }));
    expect(r.event.invalidReason).toBe("dup-name-place-day");
  });
  it("去背占比異常 → 無效", async () => {
    const r = await recordFoodEvent(food({ coverage: 0.001 }));
    expect(r.event.invalidReason).toBe("coverage");
  });
  it("第 11 筆有效收藏超過每日上限 → 無效", async () => {
    for (let i = 0; i < 10; i++) expect((await recordFoodEvent(food({ lat: north(i * 500) }))).event.valid).toBe(true);
    const r = await recordFoodEvent(food({ lat: north(9000) }));
    expect(r.event.invalidReason).toBe("daily-cap");
  });
  it("即時事件使用「有效時間」，不被食物上的舊時間戳騙過", async () => {
    const r = await recordFoodEvent(food({ createdAt: T("2026-11-10T10:00") }), { live: true });
    expect(r.event.dayKey).toBe("2026-11-15");
  });
});

// ───────── 每日任務 ─────────

describe("每日任務：進度、領取、重複領取", () => {
  it("新增有效收藏後，任務進度推進、可領取；領取入帳並顯示結果", async () => {
    let s = await loadSnapshot();
    expect(s.todayQuests.find((q) => q.def.id === "collect-1")?.state).toBe("progress");
    await recordFoodEvent(food());
    s = await loadSnapshot();
    expect(s.todayQuests.find((q) => q.def.id === "collect-1")?.state).toBe("claimable");
    expect(s.claimableCount).toBeGreaterThanOrEqual(2); // collect-1 與 new-name-1
    const r = await claimQuest("collect-1", "2026-11-15");
    const def = QUESTS.find((q) => q.id === "collect-1")!;
    expect(r.entry.amount).toBe(def.reward);
    expect(r.entry.type).toBe("earn");
    expect(r.entry.idem).toBe("quest:2026-11-15:collect-1");
    s = await loadSnapshot();
    expect(s.todayQuests.find((q) => q.def.id === "collect-1")?.state).toBe("claimed");
  });
  it("重複領取同一個任務 → ALREADY_CLAIMED，點數不會多一次", async () => {
    await recordFoodEvent(food());
    await claimQuest("collect-1", "2026-11-15");
    const before = await balance();
    await expectCode(claimQuest("collect-1", "2026-11-15"), "ALREADY_CLAIMED");
    expect(await balance()).toBe(before);
  });
  it("同時按兩次領取（並行）→ 只成功一次", async () => {
    await recordFoodEvent(food());
    const rs = await Promise.allSettled([claimQuest("collect-1", "2026-11-15"), claimQuest("collect-1", "2026-11-15")]);
    expect(rs.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await ledger()).filter((e) => e.idem === "quest:2026-11-15:collect-1")).toHaveLength(1);
  });
  it("未完成不能領；不存在的任務或未來日期不能領", async () => {
    await expectCode(claimQuest("collect-1", "2026-11-15"), "NOT_COMPLETE");
    await expectCode(claimQuest("nope", "2026-11-15"), "INVALID");
    await expectCode(claimQuest("collect-1", "2026-11-16"), "INVALID");
    await expectCode(claimQuest("collect-1", "bad"), "INVALID");
    expect(await ledger()).toHaveLength(0);
  });
  it("只是開啟頁面（載入快照）不會產生進度或點數", async () => {
    for (let i = 0; i < 3; i++) await loadSnapshot();
    const s = await loadSnapshot();
    expect(s.todayQuests.every((q) => q.current === 0)).toBe(true);
    expect(s.balance).toBe(0);
  });
  it("「新名稱」任務：同名第二次不算；換日後同名也不算新", async () => {
    await recordFoodEvent(food({ name: "小籠包" }));
    await claimQuest("new-name-1", "2026-11-15");
    setNow("2026-11-16T09:00");
    await recordFoodEvent(food({ name: "小籠包", lat: north(5000) }));
    const s = await loadSnapshot();
    const q = s.todayQuests.find((x) => x.def.id === "new-name-1")!;
    expect(q.current).toBe(0);
    expect(s.todayQuests.find((x) => x.def.id === "collect-1")!.current).toBe(1);
  });
  it("「不同地點」任務：需 2 個相距 ≥300 m 的 GPS 點；手動選點不算", async () => {
    await recordFoodEvent(food({ lat: north(0) }));
    await recordFoodEvent(food({ lat: north(500), source: "manual", accuracy: null }));
    let q = (await loadSnapshot()).todayQuests.find((x) => x.def.id === "places-2")!;
    expect(q.current).toBe(1);
    await expectCode(claimQuest("places-2", "2026-11-15"), "NOT_COMPLETE");
    await recordFoodEvent(food({ lat: north(500) }));
    q = (await loadSnapshot()).todayQuests.find((x) => x.def.id === "places-2")!;
    expect(q.current).toBe(2);
    await claimQuest("places-2", "2026-11-15");
  });
});

describe("每日重置與跨日", () => {
  it("23:59 的收藏算當天，00:00 的收藏算隔天；隔天進度從 0 開始", async () => {
    setNow("2026-11-15T23:59");
    await recordFoodEvent(food());
    setNow("2026-11-16T00:00");
    await recordFoodEvent(food({ lat: north(900) }));
    const s = await loadSnapshot();
    expect(s.today).toBe("2026-11-16");
    expect(s.todayQuests.find((q) => q.def.id === "collect-1")!.current).toBe(1);
    expect(s.yesterdayQuests.find((q) => q.def.id === "collect-1")!.current).toBe(1);
  });
  it("昨天完成但沒領的任務，今天結束前仍可領（寬限 1 天）；今天的進度不受影響", async () => {
    setNow("2026-11-15T20:00");
    await recordFoodEvent(food());
    setNow("2026-11-16T08:00");
    const s = await loadSnapshot();
    expect(s.yesterdayQuests.find((q) => q.def.id === "collect-1")!.state).toBe("claimable");
    expect(s.todayQuests.find((q) => q.def.id === "collect-1")!.state).toBe("progress");
    await claimQuest("collect-1", "2026-11-15");
    await expectCode(claimQuest("collect-1", "2026-11-15"), "ALREADY_CLAIMED");
    await expectCode(claimQuest("collect-1", "2026-11-16"), "NOT_COMPLETE");
  });
  it("超過寬限期（前天的任務）→ CLAIM_EXPIRED，狀態顯示已錯過", async () => {
    setNow("2026-11-15T20:00");
    await recordFoodEvent(food());
    setNow("2026-11-17T00:00");
    await expectCode(claimQuest("collect-1", "2026-11-15"), "CLAIM_EXPIRED");
    expect(await ledger()).toHaveLength(0);
  });
  it("領取期限的邊界：隔天 23:59 可領，再隔天 00:00 不可領", async () => {
    setNow("2026-11-15T12:00");
    await recordFoodEvent(food());
    setNow("2026-11-16T23:59");
    await claimQuest("collect-1", "2026-11-15");
    setNow("2026-11-15T12:00");
    await resetRewardsData();
    await recordFoodEvent(food());
    setNow("2026-11-17T00:00");
    await expectCode(claimQuest("collect-1", "2026-11-15"), "CLAIM_EXPIRED");
  });
  it("把裝置時間調回去：已過期的任務不會重新開放、新收藏仍算「有效時間」那一天", async () => {
    setNow("2026-11-15T12:00");
    await recordFoodEvent(food());
    setNow("2026-11-17T12:00");
    await loadSnapshot(); // 記下見過的最大時間
    setNow("2026-11-15T13:00"); // 使用者把時間調回
    await expectCode(claimQuest("collect-1", "2026-11-15"), "CLAIM_EXPIRED");
    const r = await recordFoodEvent(food({ lat: north(900) }));
    expect(r.event.dayKey).toBe("2026-11-17");
    const s = await loadSnapshot();
    expect(s.today).toBe("2026-11-17");
    expect(s.clockSkewWarn).toBe(true);
  });
  it("即使那次操作本身失敗了，時鐘防護也已經記住（失敗的交易不會把它一起回滾）", async () => {
    await recordFoodEvent(food());
    setNow("2026-11-17T12:00");
    await expectCode(claimQuest("collect-1", "2026-11-15"), "CLAIM_EXPIRED"); // 失敗，但已記下 11/17
    setNow("2026-11-15T13:00");
    await expectCode(claimQuest("collect-1", "2026-11-15"), "CLAIM_EXPIRED");
    expect(await ledger()).toHaveLength(0);
  });
  it("時鐘調回不會讓已領過的任務再領一次", async () => {
    await recordFoodEvent(food());
    await claimQuest("collect-1", "2026-11-15");
    setNow("2026-11-17T12:00");
    await loadSnapshot();
    setNow("2026-11-15T10:00");
    await expectCode(claimQuest("collect-1", "2026-11-15"), "CLAIM_EXPIRED");
    expect((await ledger()).filter((e) => e.reason === "quest")).toHaveLength(1);
  });
});

// ───────── 成就 ─────────

describe("成就", () => {
  it("第一筆有效收藏解鎖「第一口」並發一次點數；重複評估不會再發", async () => {
    await recordFoodEvent(food());
    const a = await evaluateAchievements();
    expect(a.map((x) => x.id)).toEqual(["first-collect"]);
    const def = ACHIEVEMENTS.find((x) => x.id === "first-collect")!;
    expect(await balance()).toBe(def.reward);
    expect(await evaluateAchievements()).toEqual([]);
    expect(await balance()).toBe(def.reward);
  });
  it("並行評估兩次 → 只發一次", async () => {
    await recordFoodEvent(food());
    await Promise.all([evaluateAchievements(), evaluateAchievements(), evaluateAchievements()]);
    expect((await ledger()).filter((e) => e.idem === "ach:first-collect")).toHaveLength(1);
  });
  it("累積 5 筆解鎖「小有收穫」；進度顯示 4/5 → 5/5", async () => {
    for (let i = 0; i < 4; i++) await recordFoodEvent(food({ lat: north(i * 500) }));
    await evaluateAchievements();
    let s = await loadSnapshot();
    const a5 = () => s.achievements.find((x) => x.def.id === "collect-5")!;
    expect(a5().unlocked).toBe(false);
    expect(a5().progress).toBe(4);
    await recordFoodEvent(food({ lat: north(2500) }));
    const un = await evaluateAchievements();
    expect(un.map((x) => x.id)).toContain("collect-5");
    s = await loadSnapshot();
    expect(a5().unlocked).toBe(true);
  });
  it("連續 3 天 → 解鎖；探索 3 個地點 → 解鎖", async () => {
    for (const d of ["2026-11-13", "2026-11-14", "2026-11-15"]) {
      setNow(`${d}T12:00`);
      await recordFoodEvent(food({ lat: north(["2026-11-13", "2026-11-14", "2026-11-15"].indexOf(d) * 600) }));
    }
    const ids = (await evaluateAchievements()).map((x) => x.id);
    expect(ids).toContain("streak-3");
    expect(ids).toContain("places-3");
    expect(ids).not.toContain("streak-7");
  });
  it("領取任務累計 10 次 → 解鎖「任務達人」（在領取的同一個交易內）", async () => {
    // 10 天各完成並領取 collect-1
    let got: string[] = [];
    for (let i = 1; i <= 10; i++) {
      const d = `2026-11-${String(i).padStart(2, "0")}`;
      setNow(`${d}T12:00`);
      await recordFoodEvent(food({ lat: north(i * 500) }));
      const r = await claimQuest("collect-1", d);
      got = got.concat(r.unlocked.map((u) => u.id));
    }
    expect(got).toContain("quest-10");
    expect(got.filter((x) => x === "quest-10")).toHaveLength(1);
  });
  it("門檻集中設定：成就 id 唯一、累積門檻遞增、獎勵為正整數", () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    expect(new Set(QUESTS.map((a) => a.id)).size).toBe(QUESTS.length);
    const col = ACHIEVEMENTS.filter((a) => a.metric === "validTotal").map((a) => a.target);
    expect([...col]).toEqual([...col].sort((a, b) => a - b));
    for (const x of [...ACHIEVEMENTS, ...QUESTS]) {
      expect(Number.isInteger(x.reward) && x.reward > 0).toBe(true);
      expect(Number.isInteger(x.target) && x.target > 0).toBe(true);
    }
  });
});

// ───────── 刪除與防刷 ─────────

describe("刪除收藏與防刷", () => {
  it("刪除食物不會收回已領的點數與已解鎖的成就，也不會降低進度", async () => {
    const f = food();
    await recordFoodEvent(f);
    await claimQuest("collect-1", "2026-11-15");
    await evaluateAchievements();
    const bal = await balance();
    await markFoodDeleted(f.id);
    expect(await balance()).toBe(bal);
    const s = await loadSnapshot();
    expect(s.achievements.find((a) => a.def.id === "first-collect")!.unlocked).toBe(true);
    expect(s.todayQuests.find((q) => q.def.id === "collect-1")!.current).toBe(1);
    expect(s.stats.validTotal).toBe(1);
  });
  it("刪掉再重新加入同一張照片 → 無效，不能重複刷", async () => {
    const f = food({ tag: "photo-x" });
    await recordFoodEvent(f);
    await markFoodDeleted(f.id);
    const again = await recordFoodEvent(food({ tag: "photo-x" }));
    expect(again.event.valid).toBe(false);
    expect(again.event.invalidReason).toBe("dup-image");
  });
  it("刪除後重新加入同名同地同日 → 無效", async () => {
    const f = food({ name: "控肉飯" });
    await recordFoodEvent(f);
    await markFoodDeleted(f.id);
    const again = await recordFoodEvent(food({ name: "控肉飯" }));
    expect(again.event.invalidReason).toBe("dup-name-place-day");
  });
  it("修改食物名稱不會改變事件（事件是建立當下的快照）", async () => {
    const f = food({ name: "A" });
    const a = await recordFoodEvent(f);
    const b = await recordFoodEvent({ ...f, name: "B完全不同" });
    expect(b.created).toBe(false);
    expect(b.event.nameKey).toBe(a.event.nameKey);
  });
  it("刪除不存在的食物是安全的（不丟錯、不改資料）", async () => {
    await markFoodDeleted("ghost");
    expect((await loadSnapshot()).eventCount).toBe(0);
  });
});

// ───────── 點數與流水帳 ─────────

describe("點數與流水帳", () => {
  it("入帳、扣款、退款、調整都留下帳；對帳通過；餘額一致", async () => {
    await grant(2); // +200
    const r = await redeem("demo-coupon-dumpling", rid()); // -60
    await cancelRedemption(r.redemption.id); // +60
    await adjustPoints(-10, "管理員調整", "a1"); // -10
    const l = await ledger();
    expect(l.map((e) => e.type)).toEqual(["adjust", "adjust", "spend", "refund", "adjust"]);
    expect(l.map((e) => e.amount)).toEqual([100, 100, -60, 60, -10]);
    expect(verifyLedger(l)).toMatchObject({ ok: true, balance: 190 });
    expect((await loadSnapshot()).balance).toBe(190);
  });
  it("扣款超過餘額 → 失敗，餘額不變、不留帳", async () => {
    await adjustPoints(30, "測試入帳", "s1");
    await expectCode(adjustPoints(-31, "超額", "s2"), "INSUFFICIENT_POINTS");
    expect(await balance()).toBe(30);
    expect(await ledger()).toHaveLength(1);
  });
  it("餘額永遠不為負：連續並行扣款只會成功能付得起的次數", async () => {
    await adjustPoints(100, "測試入帳", "s0");
    const rs = await Promise.allSettled(Array.from({ length: 5 }, (_, i) => adjustPoints(-30, "扣款", `d${i}`)));
    expect(rs.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(await balance()).toBe(10);
    expect(verifyLedger(await ledger()).ok).toBe(true);
  });
  it("同一個冪等鍵不能入帳兩次", async () => {
    await adjustPoints(50, "測試入帳", "same");
    await expectCode(adjustPoints(50, "測試入帳", "same"), "ALREADY_CLAIMED");
    expect(await balance()).toBe(50);
  });
  it("拒絕 0、小數、方向錯誤的金額", async () => {
    await expectCode(adjustPoints(0, "x", "z1"), "INVALID");
    await expectCode(adjustPoints(1.5, "x", "z2"), "INVALID");
    await expectCode(adjustPoints(Number.NaN, "x", "z3"), "INVALID");
  });
  it("verifyLedger 能抓出被竄改的帳", () => {
    const base = (seq: number, amount: number, bal: number, idem = `i${seq}`): LedgerEntry => ({
      seq, at: 0, type: amount > 0 ? "earn" : "spend", amount, reason: "adjust", label: "", ref: null, idem, balanceAfter: bal,
    });
    expect(verifyLedger([base(1, 10, 10), base(2, -5, 5)]).ok).toBe(true);
    expect(verifyLedger([base(1, 10, 10), base(2, -5, 99)]).ok).toBe(false);
    expect(verifyLedger([base(1, 10, 10), base(3, -5, 5)]).ok).toBe(false);
    expect(verifyLedger([base(1, 10, 10), base(2, -20, -10)]).ok).toBe(false);
    expect(verifyLedger([base(1, 10, 10, "dup"), base(2, 10, 20, "dup")]).ok).toBe(false);
  });
});

// ───────── 兌換 ─────────

describe("兌換：成功流程", () => {
  it("扣點、扣庫存、發票券一次完成，票券有示範代碼", async () => {
    await grant();
    const def = DEMO_REWARDS.find((r) => r.id === "demo-coupon-dumpling")!;
    const r = await redeem(def.id, rid());
    expect(r.duplicate).toBe(false);
    expect(r.balance).toBe(100 - def.cost);
    expect(r.redemption.status).toBe("issued");
    expect(r.redemption.code).toMatch(/^DEMO-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const s = await loadSnapshot();
    expect(s.balance).toBe(100 - def.cost);
    expect(s.rewards.find((x) => x.def.id === def.id)!.remaining).toBe(def.supply - 1);
    expect(s.redemptions).toHaveLength(1);
    expect(s.redemptions[0].view).toBe("issued");
    expect((await ledger()).filter((e) => e.type === "spend")).toHaveLength(1);
  });
  it("連點兩次確認（相同 requestId，含並行）→ 只扣一次、只發一張", async () => {
    await grant();
    const id = rid();
    const [a, b] = await Promise.all([redeem("demo-coupon-dumpling", id), redeem("demo-coupon-dumpling", id)]);
    expect([a.duplicate, b.duplicate].sort()).toEqual([false, true]);
    expect(a.redemption.code).toBe(b.redemption.code);
    expect(await balance()).toBe(40);
    expect((await loadSnapshot()).redemptions).toHaveLength(1);
    const c = await redeem("demo-coupon-dumpling", id);
    expect(c.duplicate).toBe(true);
    expect(await balance()).toBe(40);
  });
  it("兌換碼不重複", async () => {
    await grant(5);
    const codes = new Set<string>();
    for (let i = 0; i < 2; i++) codes.add((await redeem("demo-coupon-dumpling", rid())).redemption.code);
    codes.add((await redeem("demo-event-sidedish", rid())).redemption.code);
    expect(codes.size).toBe(3);
  });
  it("normalizeCode 容忍大小寫、空白、少打連字號", () => {
    expect(normalizeCode("demo-abcd-2345")).toBe("DEMO-ABCD-2345");
    expect(normalizeCode(" DEMOABCD2345 ")).toBe("DEMO-ABCD-2345");
    expect(normalizeCode("ABCD-2345")).toBeNull();
    expect(normalizeCode("REAL-ABCD-2345")).toBeNull();
  });
});

describe("兌換：被擋下的情況（不扣點、不發券、不扣庫存）", () => {
  const untouched = async (before: number) => {
    expect(await balance()).toBe(before);
    expect((await loadSnapshot()).redemptions).toHaveLength(0);
    expect((await ledger()).filter((e) => e.type === "spend")).toHaveLength(0);
  };
  it("點數不足", async () => {
    await adjustPoints(59, "測試入帳", "p1");
    await expectCode(redeem("demo-coupon-dumpling", rid()), "INSUFFICIENT_POINTS");
    await untouched(59);
    expect((await loadSnapshot()).rewards.find((r) => r.def.id === "demo-coupon-dumpling")!.availability).toBe("insufficient");
  });
  it("已兌換完畢（供給 0）", async () => {
    await grant(5);
    await expectCode(redeem("demo-souvenir-soldout", rid()), "OUT_OF_STOCK");
    await untouched(500);
    expect((await loadSnapshot()).rewards.find((r) => r.def.id === "demo-souvenir-soldout")!.availability).toBe("sold-out");
  });
  it("活動已結束／尚未開始", async () => {
    await grant(2);
    await expectCode(redeem("demo-event-ended", rid()), "EVENT_ENDED");
    await expectCode(redeem("demo-event-upcoming", rid()), "EVENT_NOT_STARTED");
    await untouched(200);
    const s = await loadSnapshot();
    expect(s.rewards.find((r) => r.def.id === "demo-event-ended")!.availability).toBe("ended");
    expect(s.rewards.find((r) => r.def.id === "demo-event-upcoming")!.availability).toBe("not-started");
  });
  it("活動期間邊界：結束時刻當下仍可兌換，差 1 毫秒就不行；用有效時間判斷（調回時鐘無效）", async () => {
    await grant(3);
    const d = DEMO_REWARDS.find((r) => r.id === "demo-limited-dessert")!;
    now = d.eventEnd;
    const ok = await redeem(d.id, rid());
    await cancelRedemption(ok.redemption.id);
    now = d.eventEnd + 1;
    await expectCode(redeem(d.id, rid()), "EVENT_ENDED");
    now = d.eventStart; // 調回時鐘
    await expectCode(redeem(d.id, rid()), "EVENT_ENDED");
  });
  it("超過個人上限", async () => {
    await grant(4);
    await redeem("demo-souvenir-keychain", rid());
    await expectCode(redeem("demo-souvenir-keychain", rid()), "LIMIT_REACHED");
    expect(await balance()).toBe(250);
  });
  it("不存在的獎勵、格式錯誤的請求編號", async () => {
    await grant();
    await expectCode(redeem("nope", rid()), "NOT_FOUND");
    await expectCode(redeem("demo-coupon-dumpling", "x"), "INVALID");
    await untouched(100);
  });
  it("庫存耗盡：供給 2、個人上限 5 的獎勵，第 3 次起 OUT_OF_STOCK，庫存與點數一致", async () => {
    const t: RewardDef = { ...DEMO_REWARDS[0], id: "test-stock", supply: 2, perUserLimit: 5, cost: 10 };
    (DEMO_REWARDS as RewardDef[]).push(t);
    try {
      await grant();
      await redeem(t.id, rid());
      await redeem(t.id, rid());
      await expectCode(redeem(t.id, rid()), "OUT_OF_STOCK");
      const s = await loadSnapshot();
      expect(s.rewards.find((r) => r.def.id === t.id)!.remaining).toBe(0);
      expect(s.balance).toBe(80);
      // 並行搶最後一個：供給 3 → 並行 3 次，只有 1 次成功
      t.supply = 3;
      const rs = await Promise.allSettled([redeem(t.id, rid()), redeem(t.id, rid()), redeem(t.id, rid())]);
      expect(rs.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect((await loadSnapshot()).balance).toBe(70);
    } finally {
      (DEMO_REWARDS as RewardDef[]).pop();
    }
  });
});

describe("兌換失敗不會「扣了點卻沒發獎勵」（錯誤注入＋回滾）", () => {
  const points = [
    "ledger:before-add:redeem:r_",
    "redeem:after-spend",
    "ledger:after-add:redeem:r_",
    "redeem:after-issue",
  ];
  for (const p of points) {
    it(`在「${p}」發生錯誤 → 全部回滾，之後可正常重試`, async () => {
      await grant();
      __setFaultHook((point) => {
        if (point.startsWith(p)) throw new Error("boom");
      });
      await expect(redeem("demo-coupon-dumpling", rid())).rejects.toThrow();
      __setFaultHook(null);
      expect(await balance()).toBe(100);
      const s = await loadSnapshot();
      expect(s.redemptions).toHaveLength(0);
      expect(s.rewards.find((r) => r.def.id === "demo-coupon-dumpling")!.remaining).toBe(20);
      expect(verifyLedger(await ledger()).ok).toBe(true);
      const ok = await redeem("demo-coupon-dumpling", rid());
      expect(ok.balance).toBe(40);
    });
  }
  it("領取任務時失敗 → 不入帳，之後可再領", async () => {
    await recordFoodEvent(food());
    __setFaultHook((p) => {
      if (p.startsWith("ledger:after-add:quest:")) throw new Error("boom");
    });
    await expect(claimQuest("collect-1", "2026-11-15")).rejects.toThrow();
    __setFaultHook(null);
    expect(await ledger()).toHaveLength(0);
    await claimQuest("collect-1", "2026-11-15");
    // 10（任務）+ 20（同一個交易內順便解鎖的「第一口」成就）
    expect(await balance()).toBe(30);
    expect((await ledger()).filter((e) => e.idem === "ach:first-collect")).toHaveLength(1);
  });
  it("解鎖成就時失敗 → 點數與成就一起回滾，之後只發一次", async () => {
    await recordFoodEvent(food());
    __setFaultHook((p) => {
      if (p === "achievement:before-put:first-collect") throw new Error("boom");
    });
    await expect(evaluateAchievements()).rejects.toThrow();
    __setFaultHook(null);
    expect(await ledger()).toHaveLength(0);
    await evaluateAchievements();
    await evaluateAchievements();
    expect(await balance()).toBe(20);
  });
  it("核銷時失敗 → 票券維持未使用", async () => {
    await grant();
    const r = await redeem("demo-coupon-dumpling", rid());
    __setFaultHook((p) => {
      if (p === "merchant:use:before-put") throw new Error("boom");
    });
    await expect(merchantUse(r.redemption.code, "m-steam", "1111")).rejects.toThrow();
    __setFaultHook(null);
    expect((await loadSnapshot()).redemptions[0].status).toBe("issued");
    await merchantUse(r.redemption.code, "m-steam", "1111");
  });
});

// ───────── 退點 ─────────

describe("取消兌換與退點", () => {
  it("退點：點數退回、庫存回補、票券作廢；同一張不能退兩次；退後可重新兌換（上限只算有效票券）", async () => {
    await grant();
    const r = await redeem("demo-coupon-drink", rid()); // 80
    expect(await balance()).toBe(20);
    const c = await cancelRedemption(r.redemption.id);
    expect(c.balance).toBe(100);
    expect(c.redemption.status).toBe("refunded");
    const s = await loadSnapshot();
    expect(s.rewards.find((x) => x.def.id === "demo-coupon-drink")!.remaining).toBe(10);
    expect(s.redemptions[0].view).toBe("refunded");
    await expectCode(cancelRedemption(r.redemption.id), "BAD_STATE");
    expect(await balance()).toBe(100);
    await redeem("demo-coupon-drink", rid()); // 個人上限 1，但前一張已退點
    expect(await balance()).toBe(20);
    const l = await ledger();
    expect(l.filter((e) => e.type === "refund")).toHaveLength(1);
    expect(verifyLedger(l).ok).toBe(true);
  });
  it("並行退點兩次 → 只退一次", async () => {
    await grant();
    const r = await redeem("demo-coupon-drink", rid());
    const rs = await Promise.allSettled([cancelRedemption(r.redemption.id), cancelRedemption(r.redemption.id)]);
    expect(rs.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await balance()).toBe(100);
  });
  it("超過可取消時間、已使用、已過期、不可取消的獎勵 → 不退點", async () => {
    await grant(2);
    const a = await redeem("demo-coupon-drink", rid());
    now += 31 * 60_000;
    await expectCode(cancelRedemption(a.redemption.id), "NOT_REFUNDABLE");
    const b = await redeem("demo-coupon-dumpling", rid());
    await merchantUse(b.redemption.code, "m-steam", "1111");
    await expectCode(cancelRedemption(b.redemption.id), "ALREADY_USED");
    now += 40 * 86_400_000;
    await expectCode(cancelRedemption(a.redemption.id), "VOUCHER_EXPIRED");
    await expectCode(cancelRedemption("ghost"), "NOT_FOUND");
    expect(await balance()).toBe(200 - 80 - 60);
  });
  it("退點時失敗 → 票券與點數都維持原狀", async () => {
    await grant();
    const r = await redeem("demo-coupon-drink", rid());
    __setFaultHook((p) => {
      if (p === "cancel:after-refund") throw new Error("boom");
    });
    await expect(cancelRedemption(r.redemption.id)).rejects.toThrow();
    __setFaultHook(null);
    expect(await balance()).toBe(20);
    expect((await loadSnapshot()).redemptions[0].status).toBe("issued");
  });
});

// ───────── 核銷 ─────────

describe("優惠券核銷（示範合作店家）", () => {
  it("核銷成功一次；第二次 → ALREADY_USED；並行核銷只有一次成功", async () => {
    await grant();
    const r = await redeem("demo-coupon-dumpling", rid());
    const code = r.redemption.code.toLowerCase().replace(/-/g, "");
    const rs = await Promise.allSettled([merchantUse(code, "m-steam", "1111"), merchantUse(code, "m-steam", "1111")]);
    expect(rs.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    await expectCode(merchantUse(r.redemption.code, "m-steam", "1111"), "ALREADY_USED");
    const s = await loadSnapshot();
    expect(s.redemptions[0].status).toBe("used");
    expect(s.redemptions[0].view).toBe("used");
    expect(s.redemptions[0].usedAt).toBeTruthy();
  });
  it("PIN 錯誤、別的店家、查無此碼、格式錯誤、已退點、已過期", async () => {
    await grant(2);
    const r = await redeem("demo-coupon-dumpling", rid());
    await expectCode(merchantUse(r.redemption.code, "m-steam", "0000"), "UNAUTHORIZED");
    await expectCode(merchantUse(r.redemption.code, "ghost", "1111"), "UNAUTHORIZED");
    await expectCode(merchantUse(r.redemption.code, "m-moon", "2222"), "WRONG_MERCHANT");
    await expectCode(merchantUse("DEMO-AAAA-2222", "m-steam", "1111"), "NOT_FOUND");
    await expectCode(merchantUse("hello", "m-steam", "1111"), "INVALID");
    const b = await redeem("demo-coupon-drink", rid());
    await cancelRedemption(b.redemption.id);
    await expectCode(merchantUse(b.redemption.code, "m-moon", "2222"), "BAD_STATE");
    now += 31 * 86_400_000;
    await expectCode(merchantUse(r.redemption.code, "m-steam", "1111"), "VOUCHER_EXPIRED");
    const s = await loadSnapshot();
    expect(s.redemptions.find((x) => x.id === r.redemption.id)!.view).toBe("expired");
    expect(s.redemptions.find((x) => x.id === r.redemption.id)!.status).toBe("issued"); // 過期是推導的
  });
  it("優惠券不能走紀念品流程，紀念品不能用核銷", async () => {
    await grant(3);
    const c = await redeem("demo-coupon-dumpling", rid());
    const s = await redeem("demo-souvenir-sticker", rid());
    await expectCode(merchantMarkReady(c.redemption.code, "m-steam", "1111"), "BAD_STATE");
    await expectCode(merchantUse(s.redemption.code, "m-dex", "4444"), "BAD_STATE");
  });
});

// ───────── 紀念品履約 ─────────

describe("紀念收藏品：已兌換 → 待領取 → 已完成（無物流，沒有「已出貨」）", () => {
  it("狀態依序轉換，不能跳級、不能重複；備妥後不能取消", async () => {
    await grant(2);
    const r = await redeem("demo-souvenir-sticker", rid());
    const code = r.redemption.code;
    expect(r.redemption.status).toBe("redeemed");
    await expectCode(merchantCompletePickup(code, "m-dex", "4444"), "BAD_STATE"); // 還沒備妥
    const ready = await merchantMarkReady(code, "m-dex", "4444");
    expect(ready.status).toBe("ready");
    await expectCode(merchantMarkReady(code, "m-dex", "4444"), "BAD_STATE");
    await expectCode(cancelRedemption(r.redemption.id), "NOT_REFUNDABLE");
    const done = await merchantCompletePickup(code, "m-dex", "4444");
    expect(done.status).toBe("done");
    await expectCode(merchantCompletePickup(code, "m-dex", "4444"), "ALREADY_USED");
    const s = await loadSnapshot();
    expect(VOUCHER_TEXT[s.redemptions[0].view]).toBe("已完成");
  });
  it("備妥前可取消退點；逾期未領顯示已過期且不退點", async () => {
    await grant(2);
    const a = await redeem("demo-souvenir-sticker", rid());
    await cancelRedemption(a.redemption.id);
    expect(await balance()).toBe(200);
    const b = await redeem("demo-souvenir-sticker", rid());
    await merchantMarkReady(b.redemption.code, "m-dex", "4444");
    now += 15 * 86_400_000;
    await expectCode(merchantCompletePickup(b.redemption.code, "m-dex", "4444"), "VOUCHER_EXPIRED");
    const s = await loadSnapshot();
    expect(s.redemptions.find((x) => x.id === b.redemption.id)!.view).toBe("expired");
    expect(s.redemptions.find((x) => x.id === a.redemption.id)!.view).toBe("refunded");
    expect(await balance()).toBe(200 - 90);
  });
  it("系統中不存在「已出貨」這個狀態", () => {
    expect(Object.values(VOUCHER_TEXT)).not.toContain("已出貨");
    expect(Object.values(VOUCHER_TEXT)).toEqual(expect.arrayContaining(["已兌換", "待領取", "已完成"]));
  });
  it("紀念品沒有收件資料欄位（不蒐集個資）", async () => {
    await grant(2);
    const r = await redeem("demo-souvenir-keychain", rid());
    const keys = Object.keys(r.redemption);
    expect(keys.some((k) => /name$|phone|address|email|recipient/i.test(k) && k !== "name" && k !== "merchantName")).toBe(false);
  });
});

// ───────── 重啟與遷移 ─────────

describe("重新啟動後資料與狀態正確", () => {
  it("關閉連線再重新載入：點數、成就、票券、任務領取狀態、時鐘防護都還在", async () => {
    await recordFoodEvent(food());
    await claimQuest("collect-1", "2026-11-15");
    await evaluateAchievements();
    await grant();
    const r = await redeem("demo-coupon-dumpling", rid());
    await merchantUse(r.redemption.code, "m-steam", "1111");
    setNow("2026-11-17T10:00");
    await loadSnapshot();
    const before = await loadSnapshot();

    await closeRdb(); // 模擬關閉 App
    setNow("2026-11-15T10:00"); // 重開後裝置時間仍被調回
    const after = await loadSnapshot();
    expect(after.balance).toBe(before.balance);
    expect(after.achievements.filter((a) => a.unlocked).map((a) => a.def.id)).toEqual(
      before.achievements.filter((a) => a.unlocked).map((a) => a.def.id),
    );
    expect(after.redemptions[0].status).toBe("used");
    expect(after.today).toBe("2026-11-17");
    expect(after.ledgerCheck.ok).toBe(true);
    await expectCode(claimQuest("collect-1", "2026-11-15"), "CLAIM_EXPIRED");
    await expectCode(merchantUse(r.redemption.code, "m-steam", "1111"), "ALREADY_USED");
  });
});

describe("既有收藏的回填（遷移）", () => {
  it("啟動時把既有食物回填成事件；可重複執行；成就只發一次；舊日期的任務不可領", async () => {
    const olds = [
      food({ createdAt: T("2026-10-01T10:00"), lat: north(0) }),
      food({ createdAt: T("2026-10-02T10:00"), lat: north(600) }),
      food({ createdAt: T("2026-10-03T10:00"), lat: north(1200) }),
    ];
    // 注入一筆沒有占比的舊資料（舊版本沒有 coverage 欄位）
    delete (olds[0] as { coverage?: number }).coverage;
    const r1 = await reconcile(olds);
    expect(r1.added).toBe(3);
    const r2 = await reconcile(olds);
    expect(r2.added).toBe(0);
    let s = await loadSnapshot();
    expect(s.eventCount).toBe(3);
    expect(s.stats.validTotal).toBe(3);
    expect(s.stats.streakDays).toBe(3);
    await evaluateAchievements();
    await evaluateAchievements();
    s = await loadSnapshot();
    const unlocked = s.achievements.filter((a) => a.unlocked).map((a) => a.def.id);
    expect(unlocked).toEqual(expect.arrayContaining(["first-collect", "streak-3", "places-3"]));
    expect((await ledger()).filter((e) => e.idem === "ach:first-collect")).toHaveLength(1);
    await expectCode(claimQuest("collect-1", "2026-10-01"), "CLAIM_EXPIRED");
    expect(s.todayQuests.every((q) => q.current === 0)).toBe(true);
  });
  it("回填的舊資料套用同樣的重複照片規則，但不受每日上限影響", async () => {
    const same = [food({ tag: "dup", createdAt: T("2026-10-01T09:00") }), food({ tag: "dup", createdAt: T("2026-10-01T10:00") })];
    const many = Array.from({ length: 12 }, (_, i) => food({ createdAt: T("2026-10-05T09:00") + i, lat: north(i * 500) }));
    await reconcile([...same, ...many]);
    const s = await loadSnapshot();
    expect(s.stats.validTotal).toBe(1 + 12);
  });
  it("對應的食物已不存在 → 事件標記為已刪除，不影響進度", async () => {
    const a = food();
    await reconcile([a]);
    const r = await reconcile([]);
    expect(r.markedDeleted).toBe(1);
    expect((await loadSnapshot()).stats.validTotal).toBe(1);
    expect((await reconcile([])).markedDeleted).toBe(0);
  });
});

// ───────── 設定與管理 ─────────

describe("目錄與設定驗證（管理者修改後可用來檢查）", () => {
  it("內建示範目錄合法，且所有店家、獎勵、使用限制都標示「示範」", () => {
    expect(validateCatalog()).toEqual([]);
  });
  it("抓得出錯誤的設定", () => {
    const bad: RewardDef = { ...DEMO_REWARDS[0], cost: 0, supply: -1, eventEnd: 1, eventStart: 2, restrictions: ["可實際使用"] };
    const errs = validateCatalog([bad, { ...DEMO_REWARDS[0] }, { ...DEMO_REWARDS[0], id: "x", merchantId: "none" }]);
    expect(errs.join("\n")).toMatch(/點數必須是正整數/);
    expect(errs.join("\n")).toMatch(/供給量/);
    expect(errs.join("\n")).toMatch(/活動結束必須晚於開始/);
    expect(errs.join("\n")).toMatch(/示範.*聲明/);
    expect(errs.join("\n")).toMatch(/編號重複/);
    expect(errs.join("\n")).toMatch(/不存在/);
  });
  it("紀念品只能自取（沒有物流），優惠券不能用 pickup", () => {
    const a = validateCatalog([{ ...DEMO_REWARDS.find((r) => r.kind === "souvenir")!, method: "qr" }]);
    expect(a.join()).toMatch(/pickup/);
    const b = validateCatalog([{ ...DEMO_REWARDS[0], method: "pickup" }]);
    expect(b.join()).toMatch(/pickup/);
  });
  it("重置示範資料只清獎勵資料庫", async () => {
    await grant();
    await resetRewardsData();
    const s = await loadSnapshot();
    expect(s.balance).toBe(0);
    expect(s.ledger).toHaveLength(0);
  });
});

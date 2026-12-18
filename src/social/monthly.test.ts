import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAllFoods } from "../db";
import { closeRdb, deleteRdb } from "../rewards/rdb";
import { loadSnapshot } from "../rewards/snapshot";
import { __resetStoreForTests, addFood, initStore, removeFood } from "../store";
import type { NewFood } from "../types";
import { DEMO_FRIENDS, buildDemoMonthly, buildDemoSeed, demoFoodId } from "./demo";
import { addMonths, canVote, deadlineText, monthEndMs, monthKeyOf, monthLabel, monthStartMs, remainText, voteWindow } from "./month";
import { __setMonthlyDeps, candidatesOf, castVote, friendVoteOf, myVote, receivedRecs, reconcileVotePoints, recommendToFriends, sentRecs, voteHistory } from "./monthly";
import { SOCIAL_DB, closeSocialDb, getAll, putKv } from "./sdb";
import { __resetSocialForTests, getSocial, initSocial, removeFriend } from "./store";
import type { FriendVote } from "./types";

/** 台北時間字串 → 毫秒 */
const TP = (s: string) => Date.parse(`${s}+08:00`);

const sample = (name: string): NewFood => ({
  name,
  category: "staple",
  tags: [],
  note: "",
  cutout: new Blob(["png"], { type: "image/png" }),
  cutoutW: 300,
  cutoutH: 200,
  original: new Blob([`jpg-${name}`], { type: "image/jpeg" }),
  location: { lat: 24.15, lng: 120.67, accuracy: 18, source: "gps", at: 1 },
});

async function addAt(name: string, when: string) {
  vi.setSystemTime(TP(when));
  return addFood(sample(name));
}

describe("月份規則（台北時間）", () => {
  it("跨月以台北時間 00:00 為界，與裝置時區無關", () => {
    expect(monthKeyOf(TP("2026-11-30T23:59:59"))).toBe("2026-11");
    expect(monthKeyOf(TP("2026-12-01T00:00:00"))).toBe("2026-12");
    expect(monthKeyOf(Date.parse("2026-11-30T16:00:00Z"))).toBe("2026-12"); // UTC 16:00 = 台北 12/1 00:00
  });
  it("月份加減跨年、月初與月底時間", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(addMonths("2026-03", -14)).toBe("2025-01");
    expect(monthStartMs("2027-01")).toBe(TP("2027-01-01T00:00:00"));
    expect(monthEndMs("2026-12")).toBe(TP("2027-01-01T00:00:00"));
    expect(monthLabel("2026-02")).toBe("2026 年 2 月");
  });
  it("投票期間：當月開放、下月前 7 天補投、之後鎖定、未來月份不開放", () => {
    expect(voteWindow("2026-12", TP("2026-12-18T12:00"))).toEqual({ state: "open", deadline: TP("2027-01-01T00:00") });
    expect(voteWindow("2026-12", TP("2027-01-07T23:59:59")).state).toBe("grace");
    expect(voteWindow("2026-12", TP("2027-01-08T00:00:00")).state).toBe("locked");
    expect(voteWindow("2026-11", TP("2027-01-03T00:00")).state).toBe("locked");
    expect(voteWindow("2027-01", TP("2026-12-31T23:59")).state).toBe("future");
    expect(canVote("2026-12", TP("2027-01-03T00:00"), false)).toBe(true);
    expect(canVote("2026-12", TP("2027-01-03T00:00"), true)).toBe(false);
    expect(canVote("2026-12", TP("2026-12-20T00:00"), true)).toBe(true);
  });
  it("截止與剩餘時間的顯示", () => {
    expect(deadlineText(TP("2027-01-01T00:00"))).toBe("12/31 23:59");
    expect(remainText(TP("2027-01-01T00:00"), TP("2026-12-18T00:00"))).toBe("還有 14 天");
    expect(remainText(TP("2027-01-01T00:00"), TP("2026-12-31T20:30"))).toBe("還有 3 小時");
    expect(remainText(TP("2027-01-01T00:00"), TP("2027-01-01T00:00"))).toBe("已截止");
  });
});

describe("示範朋友的每月最愛與推薦", () => {
  it("依示範收藏的實際時間算月份；推薦對象是我", () => {
    const now = TP("2026-12-03T10:00");
    const seed = buildDemoSeed({ lat: 24, lng: 120 }, now);
    const m = buildDemoMonthly(seed.foods, "me-id", now);
    expect(m.fvotes).toHaveLength(4);
    for (const v of m.fvotes) {
      const f = seed.foods.find((x) => x.id === v.foodId)!;
      expect(v.monthKey).toBe(monthKeyOf(f.createdAt));
    }
    // 12/3 種子：阿Ken 的牛肉麵是 12 天前（11 月）
    expect(m.fvotes.find((v) => v.ownerId === DEMO_FRIENDS[1].id)!.monthKey).toBe("2026-11");
    expect(m.recs.every((r) => r.toId === "me-id")).toBe(true);
    expect(m.recs).toHaveLength(2);
  });
});

/* ======================================================================= */

async function freshAll() {
  await closeSocialDb();
  await new Promise<void>((res) => {
    const r = indexedDB.deleteDatabase(SOCIAL_DB);
    r.onsuccess = r.onerror = r.onblocked = () => res();
  });
  await deleteRdb();
  await clearAllFoods();
  __resetStoreForTests();
  __resetSocialForTests();
  await initStore();
  await initSocial();
}

const balance = async () => (await loadSnapshot()).balance;

describe("每月票選（本機）", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(TP("2026-12-18T12:00"));
    __setMonthlyDeps({ thumb: async (b) => b });
    await freshAll();
  });
  afterEach(async () => {
    vi.useRealTimers();
    await closeRdb();
  });

  it("候選只有當月收藏；第一次投票給 30 點，改票不再給、同一道不算改", async () => {
    await addAt("十一月的麵", "2026-11-28T12:00");
    const a = await addAt("十二月的飯", "2026-12-02T12:00");
    const b = await addAt("十二月的湯", "2026-12-15T12:00");
    vi.setSystemTime(TP("2026-12-18T12:00"));
    expect(candidatesOf("2026-12").map((f) => f.name)).toEqual(["十二月的湯", "十二月的飯"]);

    const r1 = await castVote("2026-12", a.id);
    expect([r1.first, r1.points, r1.pointsError]).toEqual([true, 30, null]);
    expect(myVote("2026-12")?.name).toBe("十二月的飯");
    expect(await balance()).toBe(30);

    const r2 = await castVote("2026-12", b.id);
    expect([r2.first, r2.points, r2.vote.changes]).toEqual([false, 0, 1]);
    expect(myVote("2026-12")?.foodId).toBe(b.id);
    expect(await balance()).toBe(30);

    const r3 = await castVote("2026-12", b.id);
    expect(r3.unchanged).toBe(true);
    expect(await reconcileVotePoints()).toBe(0);
    expect(await balance()).toBe(30);
  });

  it("不能選別的月份收藏的美食、不能投未來月份、找不到的美食被拒", async () => {
    const nov = await addAt("十一月的麵", "2026-11-28T12:00");
    vi.setSystemTime(TP("2026-12-18T12:00"));
    await expect(castVote("2026-12", nov.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(castVote("2027-01", nov.id)).rejects.toThrow("還沒開始");
    await expect(castVote("2026-12", "nope")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(castVote("2026-13", nov.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("下個月前 7 天可以補投上個月（也給點數）；投過就不能再改；第 8 天起鎖定", async () => {
    const a = await addAt("十二月 A", "2026-12-05T12:00");
    const b = await addAt("十二月 B", "2026-12-06T12:00");
    vi.setSystemTime(TP("2027-01-03T09:00"));
    const r = await castVote("2026-12", a.id);
    expect(r.points).toBe(30);
    await expect(castVote("2026-12", b.id)).rejects.toThrow("不能再改");
    vi.setSystemTime(TP("2027-01-08T00:00"));
    expect(voteWindow("2026-12", Date.now()).state).toBe("locked");
  });

  it("時鐘防護：時間往後走過後把時鐘調回去，已鎖定的月份不會重新開放", async () => {
    const a = await addAt("十二月 A", "2026-12-05T12:00");
    vi.setSystemTime(TP("2027-02-01T09:00"));
    await expect(castVote("2026-12", a.id)).rejects.toThrow("已經結束");
    vi.setSystemTime(TP("2026-12-20T09:00")); // 調回去
    await expect(castVote("2026-12", a.id)).rejects.toThrow("已經結束");
  });

  it("刪除被選的美食後，每月紀錄仍保留快照；本月可以改選別道", async () => {
    const a = await addAt("要刪的", "2026-12-05T12:00");
    const b = await addAt("留著的", "2026-12-06T12:00");
    vi.setSystemTime(TP("2026-12-18T12:00"));
    await castVote("2026-12", a.id);
    await removeFood(a.id);
    expect(myVote("2026-12")?.name).toBe("要刪的");
    expect((await getAll<{ monthKey: string; thumb: Blob | null }>("votes"))[0].thumb).toBeInstanceOf(Blob);
    await castVote("2026-12", b.id);
    expect(voteHistory().map((v) => v.name)).toEqual(["留著的"]);
  });

  it("每月紀錄依月份新到舊；重新啟動後仍在", async () => {
    const a = await addAt("十一月", "2026-11-10T12:00");
    vi.setSystemTime(TP("2026-11-20T12:00"));
    await castVote("2026-11", a.id);
    const b = await addAt("十二月", "2026-12-10T12:00");
    vi.setSystemTime(TP("2026-12-20T12:00"));
    await castVote("2026-12", b.id);
    expect(await balance()).toBe(60);
    await closeSocialDb();
    __resetSocialForTests();
    await initSocial();
    expect(voteHistory().map((v) => v.monthKey)).toEqual(["2026-12", "2026-11"]);
  });

  it("站內推薦：要先選出最愛、只能推薦給朋友、附言上限、同一位朋友同一月只留一筆", async () => {
    const taro = DEMO_FRIENDS[0];
    const ken = DEMO_FRIENDS[1];
    await expect(recommendToFriends("2026-12", [taro.id], "")).rejects.toThrow("還沒有選出最愛");
    const a = await addAt("十二月", "2026-12-10T12:00");
    vi.setSystemTime(TP("2026-12-18T12:00"));
    await castVote("2026-12", a.id);
    await expect(recommendToFriends("2026-12", [], "")).rejects.toThrow("至少選一位");
    await expect(recommendToFriends("2026-12", ["stranger"], "")).rejects.toThrow("朋友列表");
    await expect(recommendToFriends("2026-12", [taro.id], "字".repeat(101))).rejects.toThrow("最多 100");
    await recommendToFriends("2026-12", [taro.id, ken.id, taro.id], "  一定要吃  ");
    expect(sentRecs("2026-12").map((r) => [r.toId, r.message, r.name])).toEqual([
      [taro.id, "一定要吃", "十二月"],
      [ken.id, "一定要吃", "十二月"],
    ]);
    await recommendToFriends("2026-12", [taro.id], "改一下附言");
    expect(sentRecs("2026-12")).toHaveLength(2);
    expect(sentRecs("2026-12").find((r) => r.toId === taro.id)!.message).toBe("改一下附言");
  });

  it("示範朋友：有每月最愛、有推薦給我的；移除朋友時一併清除；舊版升級時會補上", async () => {
    const taro = DEMO_FRIENDS[0];
    const s = getSocial();
    expect(s.fvotes).toHaveLength(4);
    const v = friendVoteOf(taro.id, s.fvotes.find((x) => x.ownerId === taro.id)!.monthKey)!;
    expect(v.foodId).toBe(demoFoodId(taro.handle, "daifuku"));
    expect(receivedRecs().map((r) => r.fromId).sort()).toEqual([taro.id, DEMO_FRIENDS[2].id].sort());
    await removeFriend(taro.id);
    expect(getSocial().fvotes.some((x) => x.ownerId === taro.id)).toBe(false);
    expect(getSocial().recs.some((x) => x.fromId === taro.id)).toBe(false);
    // 模擬「只有交友、還沒有票選」的舊資料：清掉旗標與資料後重新啟動
    await putKv("demoMonthlySeeded", false);
    const { tx } = await import("./sdb");
    await tx(["fvotes", "recs"], "readwrite", (st) => {
      st("fvotes").clear();
      st("recs").clear();
    });
    await closeSocialDb();
    __resetSocialForTests();
    await initSocial();
    expect((await getAll<FriendVote>("fvotes")).length).toBe(3); // 小芋圓已被移除，剩 3 位
  });
});

describe("月底提醒卡片", () => {
  it("每月最後 3 天才跳（台北時間）；選過、沒有收藏、今天跳過都不跳", async () => {
    const { inLastDays, shouldPrompt } = await import("./month");
    expect(inLastDays(TP("2026-12-28T23:59:59"))).toBe(false);
    expect(inLastDays(TP("2026-12-29T00:00:00"))).toBe(true);
    expect(inLastDays(TP("2026-12-31T23:59:59"))).toBe(true);
    expect(inLastDays(TP("2027-02-26T00:00:00"))).toBe(true); // 2 月只有 28 天
    expect(inLastDays(TP("2027-02-25T23:00:00"))).toBe(false);
    const base = { now: TP("2026-12-30T08:00"), hasVote: false, candidateCount: 2, lastShownDay: null };
    expect(shouldPrompt(base)).toBe(true);
    expect(shouldPrompt({ ...base, hasVote: true })).toBe(false);
    expect(shouldPrompt({ ...base, candidateCount: 0 })).toBe(false);
    expect(shouldPrompt({ ...base, lastShownDay: "2026-12-30" })).toBe(false);
    expect(shouldPrompt({ ...base, lastShownDay: "2026-12-29" })).toBe(true);
    expect(shouldPrompt({ ...base, now: TP("2026-12-20T08:00") })).toBe(false);
  });
});

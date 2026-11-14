import { describe, expect, it } from "vitest";
import { RULES } from "./config";
import {
  countDistinctPlaces,
  currentStreak,
  dayStats,
  distanceM,
  judge,
  longestStreak,
  type Candidate,
} from "./stats";
import type { EventRec } from "./types";

let seq = 0;
const cand = (o: Partial<Candidate> = {}): Candidate => ({
  dayKey: "2026-11-15",
  nameKey: "n1",
  imageHash: `h${++seq}`,
  lat: 25.033,
  lng: 121.5654,
  accuracy: 20,
  source: "gps",
  coverage: 0.4,
  ...o,
});
const ev = (o: Partial<EventRec> & Partial<Candidate> = {}): EventRec => {
  const c = cand(o);
  const j = judge(c, [], false);
  return { foodId: `f${++seq}`, at: seq, ...c, ...j, legacy: false, ...o } as EventRec;
};
/** 往北移動 m 公尺（1° 緯度 ≈ 111,195 m） */
const north = (m: number) => 25.033 + m / 111_195;

describe("distanceM", () => {
  it("0.001° 緯度約 111 公尺", () => {
    const d = distanceM({ lat: 25, lng: 121 }, { lat: 25.001, lng: 121 });
    expect(d).toBeGreaterThan(110);
    expect(d).toBeLessThan(112);
  });
  it("同一點為 0", () => expect(distanceM({ lat: 1, lng: 2 }, { lat: 1, lng: 2 })).toBe(0));
});

describe("有效收藏判定 judge()", () => {
  it("正常收藏有效，名稱是新的、GPS 精度足夠", () => {
    expect(judge(cand(), [], false)).toEqual({ valid: true, invalidReason: null, newName: true, gpsOk: true });
  });
  it("去背占比太小或太大 → coverage（舊資料沒有占比則不檢查）", () => {
    expect(judge(cand({ coverage: RULES.valid.coverageMin - 0.01 }), [], false).invalidReason).toBe("coverage");
    expect(judge(cand({ coverage: RULES.valid.coverageMax + 0.01 }), [], false).invalidReason).toBe("coverage");
    expect(judge(cand({ coverage: null }), [], false).valid).toBe(true);
  });
  it("同一張照片（雜湊相同）→ dup-image，即使名稱、地點、日期都不同", () => {
    const a = ev({ imageHash: "same" });
    const j = judge(cand({ imageHash: "same", nameKey: "other", lat: north(5000), dayKey: "2026-12-01" }), [a], false);
    expect(j.invalidReason).toBe("dup-image");
  });
  it("先前是無效的事件，同一張照片也算重複", () => {
    const bad = ev({ imageHash: "x", coverage: 0.001 });
    expect(bad.valid).toBe(false);
    expect(judge(cand({ imageHash: "x" }), [bad], false).invalidReason).toBe("dup-image");
  });
  it("同名＋100 m 內＋同一天 → 重複；超過 100 m、不同天、不同名都不算重複", () => {
    const a = ev({ nameKey: "noodle" });
    expect(judge(cand({ nameKey: "noodle", lat: north(60) }), [a], false).invalidReason).toBe("dup-name-place-day");
    expect(judge(cand({ nameKey: "noodle", lat: north(150) }), [a], false).valid).toBe(true);
    expect(judge(cand({ nameKey: "noodle", dayKey: "2026-11-16" }), [a], false).valid).toBe(true);
    expect(judge(cand({ nameKey: "other" }), [a], false).valid).toBe(true);
  });
  it("每日有效收藏上限：第 11 筆不計入；回填的舊資料不套用上限", () => {
    const prior: EventRec[] = [];
    for (let i = 0; i < RULES.valid.dailyValidCap; i++) prior.push(ev({ nameKey: `n${i}`, lat: north(i * 500) }));
    expect(prior.every((e) => e.valid)).toBe(true);
    expect(judge(cand({ nameKey: "extra" }), prior, false).invalidReason).toBe("daily-cap");
    expect(judge(cand({ nameKey: "extra" }), prior, true).valid).toBe(true);
    expect(judge(cand({ nameKey: "extra", dayKey: "2026-11-16" }), prior, false).valid).toBe(true);
  });
  it("newName：只有第一次出現的有效名稱才是新名稱；無效事件的名稱不算", () => {
    const a = ev({ nameKey: "a" });
    expect(judge(cand({ nameKey: "a", dayKey: "2026-11-20" }), [a], false).newName).toBe(false);
    const bad = ev({ nameKey: "b", coverage: 0.001 });
    expect(judge(cand({ nameKey: "b" }), [bad], false).newName).toBe(true);
    expect(judge(cand({ nameKey: "c", coverage: 0.001 }), [], false).newName).toBe(false);
  });
  it("gpsOk：手動選點、精度 >150 m、無精度都不算", () => {
    expect(judge(cand({ source: "manual", accuracy: null }), [], false).gpsOk).toBe(false);
    expect(judge(cand({ accuracy: 151 }), [], false).gpsOk).toBe(false);
    expect(judge(cand({ accuracy: 150 }), [], false).gpsOk).toBe(true);
    expect(judge(cand({ accuracy: null }), [], false).gpsOk).toBe(false);
  });
});

describe("不同地點", () => {
  it("相距 <300 m 算同一地點，≥300 m 才算不同", () => {
    expect(countDistinctPlaces([ev({ nameKey: "a" }), ev({ nameKey: "b", lat: north(200) })])).toBe(1);
    expect(countDistinctPlaces([ev({ nameKey: "a" }), ev({ nameKey: "b", lat: north(400) })])).toBe(2);
  });
  it("手動選點、低精度 GPS、無效事件都不計", () => {
    const manual = ev({ nameKey: "m", source: "manual", accuracy: null, lat: north(1000) });
    const poor = ev({ nameKey: "p", accuracy: 400, lat: north(2000) });
    const invalid = ev({ nameKey: "i", coverage: 0.001, lat: north(3000) });
    expect(countDistinctPlaces([ev({ nameKey: "a" }), manual, poor, invalid])).toBe(1);
  });
  it("A→B→回到 A 附近仍只有 2 個地點", () => {
    const a1 = ev({ nameKey: "a" });
    const b = ev({ nameKey: "b", lat: north(500) });
    const a2 = ev({ nameKey: "c", lat: north(20) });
    expect(countDistinctPlaces([a1, b, a2])).toBe(2);
  });
  it("dayStats 只看當天", () => {
    const e1 = ev({ nameKey: "a", dayKey: "2026-11-15" });
    const e2 = ev({ nameKey: "b", dayKey: "2026-11-16", lat: north(900) });
    expect(dayStats([e1, e2], "2026-11-15")).toEqual({ validCount: 1, newNames: 1, distinctPlaces: 1 });
    expect(dayStats([e1, e2], "2026-11-17")).toEqual({ validCount: 0, newNames: 0, distinctPlaces: 0 });
  });
});

describe("連續天數", () => {
  const day = (d: string, extra: Partial<EventRec> = {}) => ev({ dayKey: d, nameKey: d, ...extra });
  it("最長連續（跨月）", () => {
    const e = [day("2026-10-30"), day("2026-10-31"), day("2026-11-01"), day("2026-11-05")];
    expect(longestStreak(e)).toBe(3);
  });
  it("同一天多筆只算一天；無效事件不算", () => {
    const e = [day("2026-11-01"), day("2026-11-01"), day("2026-11-02", { valid: false })];
    expect(longestStreak(e)).toBe(1);
  });
  it("目前連續：今天還沒記錄時從昨天往回算；斷掉則為 0", () => {
    const e = [day("2026-11-13"), day("2026-11-14")];
    expect(currentStreak(e, "2026-11-15")).toBe(2);
    expect(currentStreak(e, "2026-11-16")).toBe(0);
    expect(currentStreak([...e, day("2026-11-15")], "2026-11-15")).toBe(3);
  });
});

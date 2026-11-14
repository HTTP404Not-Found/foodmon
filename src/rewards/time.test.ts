import { describe, expect, it } from "vitest";
import { addDays, dayKeyOf, dayStartMs, formatCountdown, nextResetMs, taipeiToMs } from "./time";

describe("台北時間切日（固定 UTC+8，與裝置時區無關）", () => {
  it("台北 23:59:59 屬於當天，00:00:00 屬於隔天", () => {
    expect(dayKeyOf(taipeiToMs("2026-11-15T23:59") + 59_000)).toBe("2026-11-15");
    expect(dayKeyOf(taipeiToMs("2026-11-16T00:00"))).toBe("2026-11-16");
  });
  it("UTC 16:00 正好是台北隔天 00:00", () => {
    expect(dayKeyOf(Date.UTC(2026, 10, 15, 15, 59, 59))).toBe("2026-11-15");
    expect(dayKeyOf(Date.UTC(2026, 10, 15, 16, 0, 0))).toBe("2026-11-16");
  });
  it("dayStartMs 與 dayKeyOf 互為反函數", () => {
    for (const k of ["2026-01-01", "2026-02-28", "2027-12-31"]) expect(dayKeyOf(dayStartMs(k))).toBe(k);
    expect(dayKeyOf(dayStartMs("2026-11-15") - 1)).toBe("2026-11-14");
  });
  it("addDays 跨月、跨年、閏日", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addDays("2026-11-15", 0)).toBe("2026-11-15");
  });
  it("nextResetMs 是下一個台北 00:00", () => {
    const t = taipeiToMs("2026-11-15T18:30");
    expect(nextResetMs(t)).toBe(taipeiToMs("2026-11-16T00:00"));
    expect(nextResetMs(taipeiToMs("2026-11-16T00:00"))).toBe(taipeiToMs("2026-11-17T00:00"));
  });
  it("倒數顯示", () => {
    expect(formatCountdown(5.5 * 3600_000)).toBe("5 小時 30 分");
    expect(formatCountdown(90_000)).toBe("1 分");
    expect(formatCountdown(-5)).toBe("0 分");
  });
  it("taipeiToMs 格式錯誤會丟錯", () => {
    expect(() => taipeiToMs("2026/11/15")).toThrow();
  });
});

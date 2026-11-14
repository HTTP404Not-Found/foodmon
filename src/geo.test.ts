import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classifyAccuracy, locate, type Fix, type GeoError } from "./geo";

describe("classifyAccuracy", () => {
  it("分級", () => {
    expect(classifyAccuracy(10)).toBe("good");
    expect(classifyAccuracy(50)).toBe("good");
    expect(classifyAccuracy(51)).toBe("fair");
    expect(classifyAccuracy(150)).toBe("fair");
    expect(classifyAccuracy(151)).toBe("poor");
    expect(classifyAccuracy(null)).toBe("poor");
    expect(classifyAccuracy(NaN)).toBe("poor");
  });
});

type Ok = (p: GeolocationPosition) => void;
type Err = (e: GeolocationPositionError) => void;

function mockGeo() {
  let ok: Ok = () => {};
  let err: Err = () => {};
  const cleared: number[] = [];
  const geolocation = {
    watchPosition: (s: Ok, e: Err) => {
      ok = s;
      err = e;
      return 7;
    },
    clearWatch: (id: number) => cleared.push(id),
  };
  vi.stubGlobal("navigator", { geolocation });
  const pos = (accuracy: number, lat = 25, lng = 121) =>
    ({ coords: { latitude: lat, longitude: lng, accuracy }, timestamp: 1 }) as GeolocationPosition;
  return {
    emit: (accuracy: number, lat?: number, lng?: number) => ok(pos(accuracy, lat, lng)),
    fail: (code: number) => err({ code } as GeolocationPositionError),
    cleared,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("isSecureContext", true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("locate", () => {
  it("非安全連線 → insecure", async () => {
    vi.stubGlobal("isSecureContext", false);
    mockGeo();
    const errs: GeoError[] = [];
    locate({ onFix: () => {}, onError: (e) => errs.push(e) });
    await Promise.resolve();
    expect(errs[0]?.kind).toBe("insecure");
  });

  it("使用者拒絕 → denied，且停止監聽", () => {
    const g = mockGeo();
    const errs: GeoError[] = [];
    locate({ onFix: () => {}, onError: (e) => errs.push(e) });
    g.fail(1);
    expect(errs.map((e) => e.kind)).toEqual(["denied"]);
    expect(g.cleared).toEqual([7]);
  });

  it("精度足夠就提早結束（final）", () => {
    const g = mockGeo();
    const fixes: Array<[Fix, boolean]> = [];
    locate({ onFix: (f, fin) => fixes.push([f, fin]), onError: () => {} }, { goodEnoughM: 30 });
    g.emit(200);
    g.emit(25);
    expect(fixes.map(([f, fin]) => [f.accuracy, fin])).toEqual([
      [200, false],
      [25, true],
    ]);
    expect(g.cleared).toEqual([7]);
  });

  it("精度一直不夠 → 時間到時回報目前最佳的一筆（final）", () => {
    const g = mockGeo();
    const fixes: Array<[number, boolean]> = [];
    locate({ onFix: (f, fin) => fixes.push([f.accuracy, fin]), onError: () => {} }, { maxMs: 5000 });
    g.emit(400);
    g.emit(300);
    g.emit(350); // 較差的不會覆蓋最佳
    vi.advanceTimersByTime(5000);
    expect(fixes.at(-1)).toEqual([300, true]);
  });

  it("到時間仍沒有任何定位 → timeout", () => {
    mockGeo();
    const errs: GeoError[] = [];
    locate({ onFix: () => {}, onError: (e) => errs.push(e) }, { maxMs: 3000 });
    vi.advanceTimersByTime(3000);
    expect(errs.map((e) => e.kind)).toEqual(["timeout"]);
  });

  it("位置不可用（POSITION_UNAVAILABLE）→ unavailable", () => {
    const g = mockGeo();
    const errs: GeoError[] = [];
    locate({ onFix: () => {}, onError: (e) => errs.push(e) });
    g.fail(2);
    expect(errs.map((e) => e.kind)).toEqual(["unavailable"]);
  });

  it("stop() 之後不再回呼", () => {
    const g = mockGeo();
    const fixes: number[] = [];
    const stop = locate({ onFix: (f) => fixes.push(f.accuracy), onError: () => {} });
    g.emit(500);
    stop();
    g.emit(10);
    expect(fixes).toEqual([500]);
  });
});

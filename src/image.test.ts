import { describe, expect, it } from "vitest";
import { alphaCoverage, computeAlphaBBox, qualityWarnings } from "./image";

function rgba(w: number, h: number, fill: (x: number, y: number) => number) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[(y * w + x) * 4 + 3] = fill(x, y);
  return d;
}

describe("computeAlphaBBox", () => {
  it("找出不透明區域的最小外框", () => {
    const d = rgba(10, 8, (x, y) => (x >= 2 && x <= 5 && y >= 3 && y <= 6 ? 255 : 0));
    expect(computeAlphaBBox(d, 10, 8)).toEqual({ x: 2, y: 3, w: 4, h: 4 });
  });
  it("全透明回傳 null", () => {
    expect(computeAlphaBBox(rgba(4, 4, () => 0), 4, 4)).toBeNull();
  });
  it("忽略低於門檻的雜訊", () => {
    const d = rgba(6, 6, (x, y) => (x === 0 && y === 0 ? 10 : x === 3 && y === 3 ? 255 : 0));
    expect(computeAlphaBBox(d, 6, 6, 16)).toEqual({ x: 3, y: 3, w: 1, h: 1 });
  });
});

describe("alphaCoverage", () => {
  it("計算實心像素比例", () => {
    const d = rgba(4, 4, (x) => (x < 2 ? 255 : 0));
    expect(alphaCoverage(d, 4, 4)).toBeCloseTo(0.5);
  });
});

describe("qualityWarnings", () => {
  it("正常比例沒有提醒", () => {
    expect(qualityWarnings(0.3)).toEqual([]);
    expect(qualityWarnings(0.03)).toEqual([]);
    expect(qualityWarnings(0.97)).toEqual([]);
  });
  it("主體太小 → 提醒可能沒去背成功", () => {
    const w = qualityWarnings(0.01);
    expect(w).toHaveLength(1);
    expect(w[0]).toContain("非常小");
  });
  it("幾乎整張保留 → 提醒背景可能沒去掉", () => {
    const w = qualityWarnings(0.99);
    expect(w).toHaveLength(1);
    expect(w[0]).toContain("背景");
  });
});

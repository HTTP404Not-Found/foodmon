import type { StickerData, StrokeData } from "./types";

/** 塗鴉用的純幾何函式（畫布像素座標 ↔ 0～1 相對座標、點簡化、橡皮擦碰撞、貼圖縮放旋轉）。 */

export interface Pt {
  x: number;
  y: number;
}

/** 太密的點丟掉（與上一個保留點距離 < minDist 像素），但一定保留最後一點，讓筆畫終點準確 */
export function simplify(points: Pt[], minDist = 2.5): Pt[] {
  if (points.length <= 2) return points.slice();
  const out: Pt[] = [points[0]];
  const d2 = minDist * minDist;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const q = out[out.length - 1];
    if ((p.x - q.x) ** 2 + (p.y - q.y) ** 2 >= d2) out.push(p);
  }
  out.push(points[points.length - 1]);
  return out;
}

/** 像素 → 扁平 0～1 陣列 */
export function toNormalized(points: Pt[], W: number, H: number): number[] {
  const out: number[] = [];
  for (const p of points) out.push(p.x / W, p.y / H);
  return out;
}

/** 扁平 0～1 陣列 → 像素 */
export function toPixels(pts: number[], W: number, H: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < pts.length; i += 2) out.push({ x: pts[i] * W, y: pts[i + 1] * H });
  return out;
}

/** 平滑的 SVG path：用相鄰點的中點做二次貝茲曲線；只有一點時畫一個小點 */
export function pathD(points: Pt[]): string {
  const f = (n: number) => Math.round(n * 10) / 10;
  if (points.length === 0) return "";
  if (points.length === 1) {
    const p = points[0];
    return `M${f(p.x)} ${f(p.y)}l0.01 0`;
  }
  let d = `M${f(points[0].x)} ${f(points[0].y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const n = points[i + 1];
    d += `Q${f(p.x)} ${f(p.y)} ${f((p.x + n.x) / 2)} ${f((p.y + n.y) / 2)}`;
  }
  const last = points[points.length - 1];
  d += `L${f(last.x)} ${f(last.y)}`;
  return d;
}

export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const x = a.x + t * dx;
  const y = a.y + t * dy;
  return Math.hypot(p.x - x, p.y - y);
}

/** 橡皮擦（半徑 r 像素）有沒有碰到這一筆 */
export function strokeHit(p: Pt, s: StrokeData, W: number, H: number, r: number): boolean {
  const pts = toPixels(s.pts, W, H);
  const tol = r + (s.width * W) / 2;
  if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.y - pts[0].y) <= tol;
  for (let i = 1; i < pts.length; i++) if (distToSegment(p, pts[i - 1], pts[i]) <= tol) return true;
  return false;
}

/** 貼圖在畫布上的中心與邊長（像素） */
export function stickerBox(s: StickerData, W: number, H: number) {
  return { cx: s.x * W, cy: s.y * H, side: s.size * W };
}

/** 點（像素）是否落在旋轉後的貼圖方框內（額外放寬 pad 像素，手指比較好點） */
export function stickerHit(p: Pt, s: StickerData, W: number, H: number, pad = 0): boolean {
  const { cx, cy, side } = stickerBox(s, W, H);
  const a = (-s.rot * Math.PI) / 180;
  const dx = p.x - cx;
  const dy = p.y - cy;
  const lx = dx * Math.cos(a) - dy * Math.sin(a);
  const ly = dx * Math.sin(a) + dy * Math.cos(a);
  const half = side / 2 + pad;
  return Math.abs(lx) <= half && Math.abs(ly) <= half;
}

/** 右下角控制點（像素）：邊長的一半往右下 45°，再依旋轉角度轉過去 */
export function stickerHandle(s: StickerData, W: number, H: number): Pt {
  const { cx, cy, side } = stickerBox(s, W, H);
  const a = (s.rot * Math.PI) / 180;
  const h = side / 2;
  return { x: cx + h * Math.cos(a) - h * Math.sin(a), y: cy + h * Math.sin(a) + h * Math.cos(a) };
}

/** 拖曳右下角控制點到 p（像素）時，新的大小與角度 */
export function fromHandle(s: StickerData, p: Pt, W: number, H: number): { size: number; rot: number } {
  const { cx, cy } = stickerBox(s, W, H);
  const dx = p.x - cx;
  const dy = p.y - cy;
  const dist = Math.hypot(dx, dy);
  const side = dist * Math.SQRT2;
  const rot = (Math.atan2(dy, dx) * 180) / Math.PI - 45;
  return { size: side / W, rot };
}

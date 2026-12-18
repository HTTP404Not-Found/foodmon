/** 圖片處理工具：解碼（含 EXIF 方向）、縮圖、去背結果裁切。全部在本機 canvas 完成。 */

export class ImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageError";
  }
}

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
type AnyCtx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function makeCanvas(w: number, h: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function ctx2d(c: AnyCanvas, readback = false): AnyCtx {
  const ctx = (c as HTMLCanvasElement).getContext("2d", { willReadFrequently: readback }) as AnyCtx | null;
  if (!ctx) throw new ImageError("此瀏覽器無法建立繪圖區");
  return ctx;
}

async function canvasToBlob(c: AnyCanvas, type: string, quality?: number): Promise<Blob> {
  if ("convertToBlob" in c) return (c as OffscreenCanvas).convertToBlob({ type, quality });
  return new Promise<Blob>((resolve, reject) =>
    (c as HTMLCanvasElement).toBlob(
      (b) => (b ? resolve(b) : reject(new ImageError("圖片編碼失敗"))),
      type,
      quality,
    ),
  );
}

export interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  close(): void;
}

/** 解碼圖片；優先 createImageBitmap（套用 EXIF 方向），失敗改用 <img>。 */
export async function decodeImage(blob: Blob): Promise<Decoded> {
  try {
    const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  } catch {
    /* 退回 <img> */
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } catch {
    throw new ImageError("無法讀取這張圖片，請改用 JPEG 或 PNG 格式");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 縮到長邊 ≤ maxEdge 並轉成 JPEG（原圖留存用，也是送進去背模型的輸入）。 */
export async function downscaleToJpeg(
  blob: Blob,
  maxEdge = 1024,
  quality = 0.88,
): Promise<{ blob: Blob; w: number; h: number }> {
  const d = await decodeImage(blob);
  try {
    if (!d.width || !d.height) throw new ImageError("圖片尺寸異常");
    const scale = Math.min(1, maxEdge / Math.max(d.width, d.height));
    const w = Math.max(1, Math.round(d.width * scale));
    const h = Math.max(1, Math.round(d.height * scale));
    const c = makeCanvas(w, h);
    const ctx = ctx2d(c);
    ctx.fillStyle = "#fff"; // JPEG 沒有透明度
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(d.source, 0, 0, w, h);
    return { blob: await canvasToBlob(c, "image/jpeg", quality), w, h };
  } finally {
    d.close();
  }
}

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 回傳 alpha > threshold 的最小外框；全透明回傳 null。純函式，方便單元測試。 */
export function computeAlphaBBox(
  rgba: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
  threshold = 16,
): Bounds | null {
  let minX = w,
    minY = h,
    maxX = -1,
    maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (rgba[row + x * 4 + 3] > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** 實心（alpha>128）像素佔整張圖的比例。 */
export function alphaCoverage(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): number {
  let n = 0;
  const total = w * h;
  for (let i = 3; i < total * 4; i += 4) if (rgba[i] > 128) n++;
  return total ? n / total : 0;
}

export interface Trimmed {
  blob: Blob;
  w: number;
  h: number;
  /** 去背前整張圖中，被判定為食物主體的比例 */
  coverage: number;
}

/** 把去背 PNG 裁到主體外框（留 pad 邊）並限制長邊，輸出透明 PNG。 */
export async function trimCutout(png: Blob, opts: { pad?: number; maxEdge?: number } = {}): Promise<Trimmed> {
  const pad = opts.pad ?? 0.04;
  const maxEdge = opts.maxEdge ?? 768;
  const d = await decodeImage(png);
  try {
    const c = makeCanvas(d.width, d.height);
    const ctx = ctx2d(c, true);
    ctx.clearRect(0, 0, d.width, d.height);
    ctx.drawImage(d.source, 0, 0);
    const data = ctx.getImageData(0, 0, d.width, d.height).data;
    const box = computeAlphaBBox(data, d.width, d.height);
    const coverage = alphaCoverage(data, d.width, d.height);
    if (!box) throw new ImageError("去背結果是全透明，沒有找到食物主體");
    const px = Math.round(Math.max(box.w, box.h) * pad);
    const sx = Math.max(0, box.x - px);
    const sy = Math.max(0, box.y - px);
    const sw = Math.min(d.width - sx, box.w + px * 2);
    const sh = Math.min(d.height - sy, box.h + px * 2);
    const scale = Math.min(1, maxEdge / Math.max(sw, sh));
    const ow = Math.max(1, Math.round(sw * scale));
    const oh = Math.max(1, Math.round(sh * scale));
    const out = makeCanvas(ow, oh);
    const octx = ctx2d(out);
    octx.clearRect(0, 0, ow, oh);
    octx.drawImage(c as CanvasImageSource, sx, sy, sw, sh, 0, 0, ow, oh);
    return { blob: await canvasToBlob(out, "image/png"), w: ow, h: oh, coverage };
  } finally {
    d.close();
  }
}

/** 主體佔比低於／高於這兩個值時，會在預覽頁提醒使用者（不阻擋流程） */
export const COVERAGE_MIN = 0.03;
export const COVERAGE_MAX = 0.97;

export function qualityWarnings(coverage: number): string[] {
  const w: string[] = [];
  if (coverage < COVERAGE_MIN) w.push("食物主體非常小，可能沒有去背成功。可拍近一點，或按「重新處理」。");
  if (coverage > COVERAGE_MAX) w.push("幾乎整張都被保留，背景可能沒有去掉。可換個背景單純的角度再試。");
  return w;
}

/** 頭像：置中裁成正方形、縮成 size×size 的 JPEG */
export async function squareAvatar(blob: Blob, size = 256): Promise<Blob> {
  const d = await decodeImage(blob);
  try {
    const side = Math.min(d.width, d.height);
    if (!side) throw new ImageError("圖片尺寸不正確");
    const c = makeCanvas(size, size);
    const g = ctx2d(c);
    g.imageSmoothingQuality = "high";
    g.drawImage(d.source, (d.width - side) / 2, (d.height - side) / 2, side, side, 0, 0, size, size);
    return await canvasToBlob(c, "image/jpeg", 0.86);
  } finally {
    d.close();
  }
}

/** 縮圖：長邊縮到 max 以內的 PNG（保留透明背景）；本來就夠小就原樣回傳 */
export async function thumbnail(blob: Blob, max = 360): Promise<Blob> {
  const d = await decodeImage(blob);
  try {
    const scale = Math.min(1, max / Math.max(d.width, d.height));
    if (scale === 1 && blob.type === "image/png") return blob;
    const w = Math.max(1, Math.round(d.width * scale));
    const h = Math.max(1, Math.round(d.height * scale));
    const c = makeCanvas(w, h);
    const g = ctx2d(c);
    g.imageSmoothingQuality = "high";
    g.drawImage(d.source, 0, 0, w, h);
    return await canvasToBlob(c, "image/png");
  } finally {
    d.close();
  }
}

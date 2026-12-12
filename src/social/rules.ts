import { SocialError } from "./identity";
import {
  COMMENT_MAX,
  PEN_COLORS,
  STICKER_SIZE,
  STROKE_POINTS_MAX,
  STROKE_WIDTH,
  type Comment,
  type Decoration,
  type StickerData,
  type StickerRef,
  type StrokeData,
} from "./types";

/**
 * 誰可以做什麼（集中在這裡，之後接後端時，伺服器要用同一套規則再檢查一次）：
 *  - 留言：收藏的擁有者與他的朋友可以留言；作者或收藏擁有者可以刪除。
 *  - 塗鴉／貼圖：畫布擁有者與他的朋友可以畫（使用者選擇「朋友也能在我的頁面上畫」）；
 *    作者可以移動、刪除自己的；畫布擁有者可以刪除任何人畫在他頁面上的東西（但不能移動別人的）。
 */

export interface Viewer {
  meId: string;
  friendIds: ReadonlySet<string>;
}

export const isOwnerOrFriend = (v: Viewer, ownerId: string) => ownerId === v.meId || v.friendIds.has(ownerId);

export const canComment = (v: Viewer, foodOwnerId: string) => isOwnerOrFriend(v, foodOwnerId);
export const canDeleteComment = (v: Viewer, c: Pick<Comment, "authorId" | "ownerId">) => c.authorId === v.meId || c.ownerId === v.meId;

export const canDecorate = (v: Viewer, surfaceOwnerId: string) => isOwnerOrFriend(v, surfaceOwnerId);
export const canRemoveDecor = (v: Viewer, d: Pick<Decoration, "authorId" | "ownerId">) => d.authorId === v.meId || d.ownerId === v.meId;
export const canMoveDecor = (v: Viewer, d: Pick<Decoration, "authorId">) => d.authorId === v.meId;

/* ---------------- 留言 ---------------- */

export function normalizeComment(raw: string): string {
  // 保留換行，但最多連續 2 個；去掉其他控制字元
  // eslint-disable-next-line no-control-regex
  const text = String(raw ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, "").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) throw new SocialError("COMMENT", "請輸入留言內容");
  if ([...text].length > COMMENT_MAX) throw new SocialError("COMMENT", `留言最多 ${COMMENT_MAX} 個字`);
  return text;
}

/* ---------------- 塗鴉資料驗證 ---------------- */

const r4 = (n: number) => Math.round(n * 10000) / 10000;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export function sanitizeStroke(d: StrokeData): StrokeData {
  if (!d || (d.tool !== "pen" && d.tool !== "marker")) throw new SocialError("DECOR", "不支援的畫筆");
  if (!(PEN_COLORS as readonly string[]).includes(d.color)) throw new SocialError("DECOR", "不支援的顏色");
  if (!finite(d.width)) throw new SocialError("DECOR", "筆畫粗細不正確");
  if (!Array.isArray(d.pts) || d.pts.length < 2 || d.pts.length % 2 !== 0) throw new SocialError("DECOR", "筆畫資料不完整");
  if (d.pts.length / 2 > STROKE_POINTS_MAX) throw new SocialError("DECOR", "這一筆太長了，請分成幾筆畫");
  const pts: number[] = [];
  for (const v of d.pts) {
    if (!finite(v)) throw new SocialError("DECOR", "筆畫資料不正確");
    pts.push(r4(clamp(v, 0, 1)));
  }
  return { tool: d.tool, color: d.color, width: r4(clamp(d.width, STROKE_WIDTH.min, STROKE_WIDTH.max)), pts };
}

export function sanitizeSticker(d: StickerData, builtinKeys: ReadonlySet<string>): StickerData {
  const ref = d?.ref as StickerRef | undefined;
  let cleanRef: StickerRef;
  if (ref?.type === "builtin" && typeof ref.key === "string" && builtinKeys.has(ref.key)) cleanRef = { type: "builtin", key: ref.key };
  else if (ref?.type === "food" && typeof ref.ownerId === "string" && typeof ref.foodId === "string" && ref.ownerId && ref.foodId)
    cleanRef = { type: "food", ownerId: ref.ownerId, foodId: ref.foodId };
  else throw new SocialError("DECOR", "找不到這張貼圖");
  if (![d.x, d.y, d.size, d.rot].every(finite)) throw new SocialError("DECOR", "貼圖位置不正確");
  let rot = d.rot % 360;
  if (rot > 180) rot -= 360;
  if (rot <= -180) rot += 360;
  return {
    ref: cleanRef,
    x: r4(clamp(d.x, 0, 1)),
    y: r4(clamp(d.y, 0, 1)),
    size: r4(clamp(d.size, STICKER_SIZE.min, STICKER_SIZE.max)),
    rot: Math.round(rot * 10) / 10,
  };
}

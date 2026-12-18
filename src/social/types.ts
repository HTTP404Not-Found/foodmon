import type { Taste } from "../types";

/**
 * Yum Catch 交友功能的資料模型。
 *
 * 目前是「純前端示範版」：所有資料只存在這支裝置的 IndexedDB（庫 yum-catch-social），
 * 沒有伺服器，所以朋友之間不會真的同步。資料形狀刻意照「之後接後端」的需求設計：
 * 每一筆都有 id、擁有者（ownerId）、作者（authorId），換成 API 時欄位可以直接對應。
 * 詳見 docs/SOCIAL-DESIGN.md。
 */

/** 頭像：沒有照片時，用名字第一個字＋底色 */
export interface AvatarSpec {
  color: string;
}

/** 我自己（免註冊：第一次開啟時自動產生） */
export interface Profile {
  id: string;
  /** 短代碼，例如 yc-7k3q9m；給朋友辨識用 */
  handle: string;
  name: string;
  avatar: AvatarSpec;
  /** 自己的頭像照片（256×256 JPEG）。示範版只存在本機，朋友看不到 */
  photo?: Blob;
  createdAt: number;
}

/** demo＝示範朋友（假資料）；invite＝用邀請連結加入的真實朋友（示範版看不到他的收藏） */
export type FriendSource = "demo" | "invite";

export interface Friend {
  id: string;
  handle: string;
  name: string;
  avatar: AvatarSpec;
  source: FriendSource;
  addedAt: number;
}

export type SharedImage = { kind: "svg"; svg: string } | { kind: "blob"; blob: Blob };

/** 朋友分享出來的一筆收藏（依使用者選擇：全部收藏都分享，不能個別關閉） */
export interface FriendFood {
  id: string;
  ownerId: string;
  name: string;
  category: string;
  taste?: Taste;
  note: string;
  tags: string[];
  image: SharedImage;
  location: { lat: number; lng: number };
  createdAt: number;
}

/** 收藏旁邊的留言。ownerId＋foodId 決定是哪一筆收藏（我的或朋友的） */
export interface Comment {
  id: string;
  ownerId: string;
  foodId: string;
  authorId: string;
  text: string;
  createdAt: number;
}

export const COMMENT_MAX = 200;
export const NAME_MAX_SOCIAL = 20;

/* ---------------- 塗鴉與貼圖 ---------------- */

/**
 * 座標一律用「相對於畫布」的 0～1：x 以寬為準、y 以高為準；粗細與貼圖大小以畫布寬為準。
 * 不同手機的畫布大小不同，這樣畫出來的位置才會對得上圖鑑格子。
 */
export interface StrokeData {
  tool: "pen" | "marker";
  color: string;
  /** 筆畫粗細（畫布寬的比例） */
  width: number;
  /** 扁平陣列 [x0, y0, x1, y1, …]，每個值 0～1 */
  pts: number[];
}

export type StickerRef = { type: "builtin"; key: string } | { type: "food"; ownerId: string; foodId: string };

export interface StickerData {
  ref: StickerRef;
  x: number;
  y: number;
  /** 邊長（畫布寬的比例） */
  size: number;
  /** 旋轉角度（度） */
  rot: number;
}

export type Decoration =
  | { id: string; surface: string; ownerId: string; authorId: string; kind: "stroke"; data: StrokeData; createdAt: number }
  | { id: string; surface: string; ownerId: string; authorId: string; kind: "sticker"; data: StickerData; createdAt: number };

export const DECOR_PER_SURFACE_MAX = 300;
export const STROKE_POINTS_MAX = 1000;
export const STROKE_WIDTH = { min: 0.004, max: 0.05 } as const;
export const STICKER_SIZE = { min: 0.06, max: 0.7 } as const;

/**
 * 畫布（surface）的識別字串：
 *  - album:<擁有者>:<頁碼>    圖鑑「手帳」排序下的第幾頁（從 0 起算，依收藏時間由舊到新，新增收藏不會讓前面的頁位移）
 *  - food:<擁有者>:<收藏 id>  某一筆收藏的詳情頁
 */
export type SurfaceInfo = { type: "album"; ownerId: string; page: number } | { type: "food"; ownerId: string; foodId: string };

export const albumSurface = (ownerId: string, page: number) => `album:${ownerId}:${page}`;
export const foodSurface = (ownerId: string, foodId: string) => `food:${ownerId}:${foodId}`;

export function parseSurface(s: string): SurfaceInfo | null {
  const m = /^(album|food):([^:]+):([^:]+)$/.exec(s);
  if (!m) return null;
  if (m[1] === "album") {
    const page = Number(m[3]);
    return Number.isInteger(page) && page >= 0 ? { type: "album", ownerId: m[2], page } : null;
  }
  return { type: "food", ownerId: m[2], foodId: m[3] };
}

/** 頭像底色（白字對比都 ≥ 4.5:1） */
export const AVATAR_COLORS = ["#1a6079", "#b5654f", "#a8680f", "#b8456f", "#1f7c99", "#c2571f", "#3f7d3f", "#a8382e", "#7a5aa0", "#2f6f6a"] as const;

/** 塗鴉筆的顏色 */
export const PEN_COLORS = ["#2a2622", "#d6453d", "#f08a24", "#f2b01e", "#3f9b5a", "#1a6079", "#e2669a", "#ffffff"] as const;

/* ---------------- 每月美食票選（5.X） ---------------- */

/**
 * 我某個月份的最愛。存一份「快照」（名稱、類別、縮圖、位置、收藏時間），
 * 之後就算刪掉那道美食，每月紀錄還是看得到。
 */
export interface MonthlyVote {
  /** YYYY-MM（台北時間）；一個月一筆，也是主鍵 */
  monthKey: string;
  foodId: string;
  name: string;
  category: string;
  taste?: import("../types").Taste;
  /** 縮圖（PNG，保留透明背景） */
  thumb: Blob | null;
  lat: number;
  lng: number;
  foodCreatedAt: number;
  votedAt: number;
  updatedAt: number;
  /** 改選了幾次 */
  changes: number;
}

/** 朋友某個月份的最愛（指向他分享的那筆收藏） */
export interface FriendVote {
  /** `${ownerId}|${monthKey}` */
  id: string;
  ownerId: string;
  monthKey: string;
  foodId: string;
  votedAt: number;
}

/**
 * 站內推薦：把某月最愛推薦給某位朋友。一位朋友一個月一筆（再推薦一次會更新附言）。
 * fromId＝我 → 我送出的；toId＝我 → 朋友推薦給我的。
 * 示範版沒有伺服器，送出的推薦朋友收不到。
 */
export interface Recommendation {
  /** `${fromId}|${toId}|${monthKey}` */
  id: string;
  fromId: string;
  toId: string;
  monthKey: string;
  foodId: string;
  name: string;
  category: string;
  message: string;
  createdAt: number;
}

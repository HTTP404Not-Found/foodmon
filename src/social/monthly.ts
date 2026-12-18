import { thumbnail } from "../image";
import { advanceClock } from "../rewards/clock";
import { MONTHLY_VOTE } from "../rewards/config";
import { claimVotePoints } from "../rewards/vote";
import { getFoodById, getState as getFoodState } from "../store";
import type { FoodRecord } from "../types";
import { SocialError } from "./identity";
import { MONTH_RE, canVote, monthKeyOf, voteWindow } from "./month";
import { tx } from "./sdb";
import { _patchSocial, getSocial } from "./store";
import type { FriendVote, MonthlyVote, Recommendation } from "./types";

/**
 * 每月美食票選（5.X）的動作。
 * 票選紀錄存在交友資料庫（yum-catch-social 的 votes／fvotes／recs），點數走任務獎勵的流水帳（冪等鍵 vote:YYYY-MM）。
 * 兩個資料庫無法同一個交易：先存票、再發點數；點數沒發成功的話，下次打開票選頁會自動補發（冪等，不會重複）。
 */

/** 有效時間：和任務獎勵共用時鐘防護（把時鐘調回去不能重新打開已鎖定的月份）；獎勵資料庫壞掉時退回裝置時間 */
let clock: () => Promise<number> = async () => {
  try {
    return (await advanceClock()).now;
  } catch {
    return Date.now();
  }
};
export const effectiveNow = () => clock();

/** 縮圖產生器（測試時換成不用解碼圖片的版本） */
let makeThumb: (b: Blob) => Promise<Blob> = (b) => thumbnail(b, 360);

export function __setMonthlyDeps(deps: { clock?: () => Promise<number>; thumb?: (b: Blob) => Promise<Blob> }) {
  if (deps.clock) clock = deps.clock;
  if (deps.thumb) makeThumb = deps.thumb;
}

/* ---------------- 查詢 ---------------- */

export const myVote = (monthKey: string, list = getSocial().votes) => list.find((v) => v.monthKey === monthKey) ?? null;

/** 某個月份我能選的美食：那個月（台北時間）收藏的，新到舊 */
export function candidatesOf(monthKey: string, foods: readonly FoodRecord[] = getFoodState().foods): FoodRecord[] {
  return foods.filter((f) => monthKeyOf(f.createdAt) === monthKey).sort((a, b) => b.createdAt - a.createdAt);
}

export const friendVoteOf = (ownerId: string, monthKey: string, list = getSocial().fvotes): FriendVote | null =>
  list.find((v) => v.ownerId === ownerId && v.monthKey === monthKey) ?? null;

/** 每月紀錄：新到舊 */
export const voteHistory = (list = getSocial().votes) => [...list].sort((a, b) => (a.monthKey < b.monthKey ? 1 : -1));

/* ---------------- 投票 ---------------- */

export interface CastResult {
  vote: MonthlyVote;
  /** 這個月第一次投票 */
  first: boolean;
  /** 這次新入帳的點數；已經發過、或點數暫時發不出去時為 0 */
  points: number;
  /** 點數發放失敗（票已經存好，之後會自動補發） */
  pointsError: string | null;
  /** 和原本選的是同一道（什麼都沒變） */
  unchanged: boolean;
}

export async function castVote(monthKey: string, foodId: string): Promise<CastResult> {
  const s = getSocial();
  if (!s.me) throw new SocialError("DB", "資料還沒準備好，請稍後再試");
  if (!MONTH_RE.test(monthKey)) throw new SocialError("NOT_FOUND", "月份不正確");
  const now = await clock();
  const existing = myVote(monthKey);
  if (!canVote(monthKey, now, !!existing)) {
    const w = voteWindow(monthKey, now);
    if (w.state === "future") throw new SocialError("FORBIDDEN", "這個月份還沒開始");
    if (w.state === "grace") throw new SocialError("FORBIDDEN", "上個月已經選過了；月份結束後不能再改");
    throw new SocialError("FORBIDDEN", "這個月份的票選已經結束");
  }
  const food = getFoodById(foodId);
  if (!food) throw new SocialError("NOT_FOUND", "找不到這道美食（可能已被刪除）");
  if (monthKeyOf(food.createdAt) !== monthKey) throw new SocialError("FORBIDDEN", "只能選這個月收藏的美食");
  if (existing && existing.foodId === foodId) return { vote: existing, first: false, points: 0, pointsError: null, unchanged: true };

  let thumb: Blob | null = null;
  try {
    thumb = await makeThumb(food.cutout);
  } catch {
    thumb = food.cutout; // 縮圖失敗就存原本的去背圖（大一點，但紀錄不會沒有圖）
  }
  const vote: MonthlyVote = {
    monthKey,
    foodId: food.id,
    name: food.name,
    category: food.category,
    ...(food.taste ? { taste: food.taste } : {}),
    thumb,
    lat: food.location.lat,
    lng: food.location.lng,
    foodCreatedAt: food.createdAt,
    votedAt: existing?.votedAt ?? now,
    updatedAt: now,
    changes: existing ? existing.changes + 1 : 0,
  };
  await tx(["votes"], "readwrite", (st) => void st("votes").put(vote));
  _patchSocial({ votes: [...getSocial().votes.filter((v) => v.monthKey !== monthKey), vote] });

  let points = 0;
  let pointsError: string | null = null;
  try {
    const entry = await claimVotePoints(monthKey);
    points = entry?.amount ?? 0;
  } catch (e) {
    pointsError = (e as Error).message;
  }
  return { vote, first: !existing, points, pointsError, unchanged: false };
}

/** 補發：每一筆投過的月份都確保點數已入帳（冪等）。回傳這次補發的總點數 */
export async function reconcileVotePoints(): Promise<number> {
  let total = 0;
  for (const v of getSocial().votes) {
    const e = await claimVotePoints(v.monthKey).catch(() => null);
    total += e?.amount ?? 0;
  }
  return total;
}

/* ---------------- 站內推薦 ---------------- */

export function normalizeRecMessage(raw: string): string {
  // eslint-disable-next-line no-control-regex
  const text = String(raw ?? "").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  if ([...text].length > MONTHLY_VOTE.messageMax) throw new SocialError("COMMENT", `附言最多 ${MONTHLY_VOTE.messageMax} 個字`);
  return text;
}

/**
 * 把某月最愛推薦給朋友（一位朋友一個月一筆，再推薦一次會更新附言）。
 * 示範版沒有伺服器：紀錄只存在這支手機，朋友收不到。
 */
export async function recommendToFriends(monthKey: string, friendIds: string[], rawMessage: string): Promise<Recommendation[]> {
  const s = getSocial();
  if (!s.me) throw new SocialError("DB", "資料還沒準備好，請稍後再試");
  const vote = myVote(monthKey);
  if (!vote) throw new SocialError("NOT_FOUND", "這個月還沒有選出最愛");
  const ids = [...new Set(friendIds)];
  if (!ids.length) throw new SocialError("FORBIDDEN", "請至少選一位朋友");
  for (const id of ids) if (!s.friends.some((f) => f.id === id)) throw new SocialError("FORBIDDEN", "只能推薦給朋友列表裡的人");
  const message = normalizeRecMessage(rawMessage);
  const now = Date.now();
  const recs: Recommendation[] = ids.map((toId) => ({
    id: `${s.me!.id}|${toId}|${monthKey}`,
    fromId: s.me!.id,
    toId,
    monthKey,
    foodId: vote.foodId,
    name: vote.name,
    category: vote.category,
    message,
    createdAt: now,
  }));
  await tx(["recs"], "readwrite", (st) => recs.forEach((r) => st("recs").put(r)));
  const keep = getSocial().recs.filter((r) => !recs.some((x) => x.id === r.id));
  _patchSocial({ recs: [...keep, ...recs] });
  return recs;
}

/** 我送出的推薦（某月份） */
export const sentRecs = (monthKey: string, list = getSocial().recs) => list.filter((r) => r.fromId === getSocial().me?.id && r.monthKey === monthKey);

/** 朋友推薦給我的（新到舊） */
export const receivedRecs = (list = getSocial().recs) => list.filter((r) => r.toId === getSocial().me?.id).sort((a, b) => b.createdAt - a.createdAt);

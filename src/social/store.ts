import { useEffect, useState } from "preact/hooks";
import { getState as getFoodState, subscribe as subscribeFoods, newId } from "../store";
import type { FoodRecord } from "../types";
import { DEFAULT_ANCHOR, DEMO_FRIEND_IDS, DEMO_FRIENDS, DEMO_REPLIES, DEMO_STICKER_KEYS, buildDemoMonthly, buildDemoSeed } from "./demo";
import { SocialError, createProfile, decodeInvite, extractInviteCode, friendFromInvite, isValidColor, normalizeSocialName } from "./identity";
import { canComment, canDecorate, canDeleteComment, canMoveDecor, canRemoveDecor, normalizeComment, sanitizeSticker, sanitizeStroke, type Viewer } from "./rules";
import { getAll, getKv, putKv, tx } from "./sdb";
import { BUILTIN_KEYS, svgDataUrl } from "./stickers";
import {
  DECOR_PER_SURFACE_MAX,
  albumSurface,
  foodSurface,
  parseSurface,
  type Comment,
  type Decoration,
  type Friend,
  type FriendFood,
  type FriendVote,
  type MonthlyVote,
  type Profile,
  type Recommendation,
  type StickerData,
  type StrokeData,
} from "./types";

/**
 * 交友功能的記憶體狀態＋動作。
 * 寫入本機資料庫成功後才更新畫面（和食物 store 一樣）。
 * 之後接後端時，把這裡的 tx(...) 換成 API 呼叫即可；畫面層只透過這些函式存取資料。
 */

export interface SocialState {
  ready: boolean;
  error: string | null;
  me: Profile | null;
  friends: Friend[];
  /** 朋友分享的收藏 */
  foods: FriendFood[];
  comments: Comment[];
  decor: Decoration[];
  /** 每月票選：我的最愛、朋友的最愛、站內推薦 */
  votes: MonthlyVote[];
  fvotes: FriendVote[];
  recs: Recommendation[];
}

const EMPTY: SocialState = { ready: false, error: null, me: null, friends: [], foods: [], comments: [], decor: [], votes: [], fvotes: [], recs: [] };
let state: SocialState = { ...EMPTY };
const listeners = new Set<() => void>();
function emit(next: Partial<SocialState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export const getSocial = () => state;

/** 給同一個資料層的其他模組（每月票選）更新狀態用；畫面不要直接呼叫 */
export function _patchSocial(next: Partial<SocialState>) {
  emit(next);
}

export function useSocial(): SocialState {
  const [s, setS] = useState(state);
  useEffect(() => {
    const l = () => setS(state);
    listeners.add(l);
    l();
    return () => {
      listeners.delete(l);
    };
  }, []);
  return s;
}

function requireMe(): Profile {
  if (!state.me) throw new SocialError("DB", "交友功能還沒準備好，請稍後再試");
  return state.me;
}

export function viewer(): Viewer {
  return { meId: state.me?.id ?? "", friendIds: new Set(state.friends.map((f) => f.id)) };
}

/* ---------------- 啟動 ---------------- */

const KV_ME = "me";
const KV_DEMO = "demoSeeded";
const KV_DEMO_MONTHLY = "demoMonthlySeeded";

let initPromise: Promise<void> | null = null;
export function initSocial(): Promise<void> {
  if (!initPromise) initPromise = doInit();
  return initPromise;
}

async function doInit() {
  try {
    let me = await getKv<Profile>(KV_ME);
    if (!me) {
      me = createProfile();
      await putKv(KV_ME, me);
    }
    // 第一次啟動自動加入示範朋友（使用者選擇「先做純前端示範」）；之後由使用者在朋友頁自行移除／加回
    if (!(await getKv<boolean>(KV_DEMO))) await writeDemo(me.id);
    // 舊版（只有交友、沒有每月票選）已加入的示範朋友：補上他們的每月最愛與推薦
    if (!(await getKv<boolean>(KV_DEMO_MONTHLY))) await writeDemoMonthly(me.id, await getAll<FriendFood>("ffoods"));
    emit({ ready: true, error: null, me, ...(await loadAll()) });
  } catch (e) {
    emit({ ready: true, error: (e as Error).message });
  }
  startFoodCascade();
}

const sortFriends = (list: Friend[]) => [...list].sort((a, b) => a.addedAt - b.addedAt);

/** 示範資料的錨點：最近一筆收藏的位置；沒有收藏時用台北市 */
function demoAnchor(): { lat: number; lng: number } {
  const f = getFoodState().foods[0];
  return f ? { lat: f.location.lat, lng: f.location.lng } : DEFAULT_ANCHOR;
}

async function loadAll() {
  const [friends, foods, comments, decor, votes, fvotes, recs] = await Promise.all([
    getAll<Friend>("friends"),
    getAll<FriendFood>("ffoods"),
    getAll<Comment>("comments"),
    getAll<Decoration>("decor"),
    getAll<MonthlyVote>("votes"),
    getAll<FriendVote>("fvotes"),
    getAll<Recommendation>("recs"),
  ]);
  return { friends: sortFriends(friends), foods, comments, decor, votes, fvotes, recs };
}

async function writeDemo(meId: string) {
  const now = Date.now();
  const seed = buildDemoSeed(demoAnchor(), now);
  const monthly = buildDemoMonthly(seed.foods, meId, now);
  await tx(["friends", "ffoods", "comments", "decor", "fvotes", "recs", "kv"], "readwrite", (s) => {
    seed.friends.forEach((x) => s("friends").put(x));
    seed.foods.forEach((x) => s("ffoods").put(x));
    seed.comments.forEach((x) => s("comments").put(x));
    seed.decor.forEach((x) => s("decor").put(x));
    monthly.fvotes.forEach((x) => s("fvotes").put(x));
    monthly.recs.forEach((x) => s("recs").put(x));
    s("kv").put({ k: KV_DEMO, v: true });
    s("kv").put({ k: KV_DEMO_MONTHLY, v: true });
  });
  return seed;
}

async function writeDemoMonthly(meId: string, foods: FriendFood[]) {
  const monthly = buildDemoMonthly(foods, meId, Date.now());
  await tx(["fvotes", "recs", "kv"], "readwrite", (s) => {
    monthly.fvotes.forEach((x) => s("fvotes").put(x));
    monthly.recs.forEach((x) => s("recs").put(x));
    s("kv").put({ k: KV_DEMO_MONTHLY, v: true });
  });
}

/** 我刪掉一筆收藏時，它的留言與詳情頁塗鴉、以及別人拿它當貼圖的貼紙，一起移除 */
let cascadeStarted = false;
function startFoodCascade() {
  if (cascadeStarted) return;
  cascadeStarted = true;
  let known = new Set(getFoodState().foods.map((f) => f.id));
  let wasReady = getFoodState().ready;
  subscribeFoods((fs) => {
    const now = new Set(fs.foods.map((f) => f.id));
    if (wasReady && fs.ready) {
      const gone = [...known].filter((id) => !now.has(id));
      if (gone.length) void cascadeMyFoods(gone).catch((e) => console.warn("[social] 清除留言失敗", e));
    }
    known = now;
    wasReady = fs.ready;
  });
}

async function cascadeMyFoods(ids: string[]) {
  const me = state.me;
  if (!me) return;
  const goneSet = new Set(ids);
  const surfaces = new Set(ids.map((id) => foodSurface(me.id, id)));
  const cIds = state.comments.filter((c) => c.ownerId === me.id && goneSet.has(c.foodId)).map((c) => c.id);
  const dIds = state.decor.filter((d) => surfaces.has(d.surface) || (d.kind === "sticker" && d.data.ref.type === "food" && d.data.ref.ownerId === me.id && goneSet.has(d.data.ref.foodId))).map((d) => d.id);
  if (!cIds.length && !dIds.length) return;
  await tx(["comments", "decor"], "readwrite", (s) => {
    cIds.forEach((id) => s("comments").delete(id));
    dIds.forEach((id) => s("decor").delete(id));
  });
  emit({ comments: state.comments.filter((c) => !cIds.includes(c.id)), decor: state.decor.filter((d) => !dIds.includes(d.id)) });
}

/* ---------------- 我的檔案 ---------------- */

export async function updateMyName(raw: string): Promise<Profile> {
  const me = requireMe();
  const name = normalizeSocialName(raw);
  const next = { ...me, name };
  await putKv(KV_ME, next);
  emit({ me: next });
  return next;
}

export async function updateMyColor(color: string): Promise<void> {
  const me = requireMe();
  if (!isValidColor(color)) throw new SocialError("NAME", "顏色不正確");
  const next = { ...me, avatar: { color } };
  await putKv(KV_ME, next);
  emit({ me: next });
}

export async function setMyPhoto(photo: Blob | null): Promise<void> {
  const me = requireMe();
  const next: Profile = { ...me };
  if (photo) next.photo = photo;
  else delete next.photo;
  await putKv(KV_ME, next);
  emit({ me: next });
}

/* ---------------- 朋友 ---------------- */

export type AddFriendResult = { status: "added" | "exists"; friend: Friend };

export async function addFriendFromInvite(input: string): Promise<AddFriendResult> {
  const me = requireMe();
  const info = decodeInvite(extractInviteCode(input));
  if (info.id === me.id) throw new SocialError("SELF", "這是你自己的邀請連結");
  const existing = state.friends.find((f) => f.id === info.id);
  if (existing) return { status: "exists", friend: existing };
  const friend = friendFromInvite(info);
  await tx(["friends"], "readwrite", (s) => void s("friends").put(friend));
  emit({ friends: sortFriends([...state.friends, friend]) });
  return { status: "added", friend };
}

/** 移除朋友：他的收藏、他留的留言與塗鴉、大家在他收藏上的留言與塗鴉、他的每月最愛、彼此的推薦，一併從這支裝置移除 */
export async function removeFriend(id: string): Promise<void> {
  requireMe();
  await removeFriendsInternal([id]);
}

async function removeFriendsInternal(ids: string[]) {
  const set = new Set(ids);
  const fIds = state.foods.filter((f) => set.has(f.ownerId)).map((f) => f.id);
  const cIds = state.comments.filter((c) => set.has(c.authorId) || set.has(c.ownerId)).map((c) => c.id);
  const dIds = state.decor.filter((d) => set.has(d.authorId) || set.has(d.ownerId) || (d.kind === "sticker" && d.data.ref.type === "food" && set.has(d.data.ref.ownerId))).map((d) => d.id);
  const vIds = state.fvotes.filter((v) => set.has(v.ownerId)).map((v) => v.id);
  const rIds = state.recs.filter((r) => set.has(r.fromId) || set.has(r.toId)).map((r) => r.id);
  await tx(["friends", "ffoods", "comments", "decor", "fvotes", "recs"], "readwrite", (s) => {
    ids.forEach((id) => s("friends").delete(id));
    fIds.forEach((id) => s("ffoods").delete(id));
    cIds.forEach((id) => s("comments").delete(id));
    dIds.forEach((id) => s("decor").delete(id));
    vIds.forEach((id) => s("fvotes").delete(id));
    rIds.forEach((id) => s("recs").delete(id));
  });
  emit({
    friends: state.friends.filter((f) => !set.has(f.id)),
    foods: state.foods.filter((f) => !fIds.includes(f.id)),
    comments: state.comments.filter((c) => !cIds.includes(c.id)),
    decor: state.decor.filter((d) => !dIds.includes(d.id)),
    fvotes: state.fvotes.filter((v) => !vIds.includes(v.id)),
    recs: state.recs.filter((r) => !rIds.includes(r.id)),
  });
}

export async function removeDemoFriends(): Promise<void> {
  requireMe();
  await removeFriendsInternal([...DEMO_FRIEND_IDS]);
}

/** 重新加入示範朋友（已經在的不會重複；之前被刪掉的留言與塗鴉也會回來） */
export async function restoreDemoFriends(): Promise<void> {
  const me = requireMe();
  await writeDemo(me.id);
  emit(await loadAll());
}

export const isDemoFriend = (id: string) => DEMO_FRIEND_IDS.has(id);

/* ---------------- 留言 ---------------- */

function foodExists(ownerId: string, foodId: string): boolean {
  if (ownerId === state.me?.id) return getFoodState().foods.some((f) => f.id === foodId);
  return state.foods.some((f) => f.ownerId === ownerId && f.id === foodId);
}

async function insertComment(c: Comment) {
  await tx(["comments"], "readwrite", (s) => void s("comments").put(c));
  emit({ comments: [...state.comments, c] });
}

export async function addComment(ownerId: string, foodId: string, raw: string): Promise<Comment> {
  const me = requireMe();
  const text = normalizeComment(raw);
  if (!canComment(viewer(), ownerId)) throw new SocialError("FORBIDDEN", "只有朋友可以在這筆收藏留言");
  if (!foodExists(ownerId, foodId)) throw new SocialError("NOT_FOUND", "找不到這筆收藏（可能已被刪除）");
  const c: Comment = { id: newId(), ownerId, foodId, authorId: me.id, text, createdAt: Date.now() };
  await insertComment(c);
  return c;
}

export async function deleteComment(id: string): Promise<void> {
  requireMe();
  const c = state.comments.find((x) => x.id === id);
  if (!c) return;
  if (!canDeleteComment(viewer(), c)) throw new SocialError("FORBIDDEN", "只能刪除自己的留言，或別人在你收藏上的留言");
  await tx(["comments"], "readwrite", (s) => void s("comments").delete(id));
  emit({ comments: state.comments.filter((x) => x.id !== id) });
}

export function commentsFor(ownerId: string, foodId: string, list = state.comments): Comment[] {
  return list.filter((c) => c.ownerId === ownerId && c.foodId === foodId).sort((a, b) => a.createdAt - b.createdAt);
}

export function commentCounts(ownerId: string, list = state.comments): Map<string, number> {
  const m = new Map<string, number>();
  for (const c of list) if (c.ownerId === ownerId) m.set(c.foodId, (m.get(c.foodId) ?? 0) + 1);
  return m;
}

/* ---------------- 塗鴉與貼圖 ---------------- */

export function decorFor(surface: string, list = state.decor): Decoration[] {
  return list.filter((d) => d.surface === surface).sort((a, b) => a.createdAt - b.createdAt);
}

function surfaceOwner(surface: string): string {
  const info = parseSurface(surface);
  if (!info) throw new SocialError("DECOR", "畫布不存在");
  if (info.type === "food" && !foodExists(info.ownerId, info.foodId)) throw new SocialError("NOT_FOUND", "找不到這筆收藏（可能已被刪除）");
  return info.ownerId;
}

function checkStickerRef(d: StickerData) {
  if (d.ref.type === "food" && !foodExists(d.ref.ownerId, d.ref.foodId)) throw new SocialError("NOT_FOUND", "這張美食貼圖的收藏已被刪除");
}

/** 遞增的時間戳（毫秒）：同一毫秒內連續畫好幾筆，順序也不會亂 */
let lastTs = 0;
function nextTs(): number {
  lastTs = Math.max(Date.now(), lastTs + 1);
  return lastTs;
}

async function insertDecor(d: Decoration) {
  await tx(["decor"], "readwrite", (s) => void s("decor").put(d));
  emit({ decor: [...state.decor, d] });
}

export async function addStroke(surface: string, data: StrokeData): Promise<Decoration> {
  const me = requireMe();
  const ownerId = surfaceOwner(surface);
  if (!canDecorate(viewer(), ownerId)) throw new SocialError("FORBIDDEN", "只有朋友可以在這一頁塗鴉");
  if (decorFor(surface).length >= DECOR_PER_SURFACE_MAX) throw new SocialError("DECOR", `這一頁的塗鴉已達上限（${DECOR_PER_SURFACE_MAX} 個）`);
  const d: Decoration = { id: newId(), surface, ownerId, authorId: me.id, kind: "stroke", data: sanitizeStroke(data), createdAt: nextTs() };
  await insertDecor(d);
  return d;
}

export async function addSticker(surface: string, data: StickerData): Promise<Decoration> {
  const me = requireMe();
  const ownerId = surfaceOwner(surface);
  if (!canDecorate(viewer(), ownerId)) throw new SocialError("FORBIDDEN", "只有朋友可以在這一頁貼貼圖");
  if (decorFor(surface).length >= DECOR_PER_SURFACE_MAX) throw new SocialError("DECOR", `這一頁的塗鴉已達上限（${DECOR_PER_SURFACE_MAX} 個）`);
  const clean = sanitizeSticker(data, BUILTIN_KEYS);
  checkStickerRef(clean);
  const d: Decoration = { id: newId(), surface, ownerId, authorId: me.id, kind: "sticker", data: clean, createdAt: nextTs() };
  await insertDecor(d);
  return d;
}

/** 移動／縮放／旋轉自己的貼圖 */
export async function moveSticker(id: string, data: Pick<StickerData, "x" | "y" | "size" | "rot">): Promise<void> {
  requireMe();
  const d = state.decor.find((x) => x.id === id);
  if (!d || d.kind !== "sticker") throw new SocialError("NOT_FOUND", "找不到這張貼圖");
  if (!canMoveDecor(viewer(), d)) throw new SocialError("FORBIDDEN", "只能移動自己貼的貼圖");
  const next: Decoration = { ...d, data: sanitizeSticker({ ...d.data, ...data }, BUILTIN_KEYS) };
  await tx(["decor"], "readwrite", (s) => void s("decor").put(next));
  emit({ decor: state.decor.map((x) => (x.id === id ? next : x)) });
}

/** 刪除（橡皮擦／刪除鈕／復原）；沒有權限的會被略過，回傳實際刪除幾個 */
export async function removeDecor(ids: string[]): Promise<number> {
  requireMe();
  const v = viewer();
  const ok = state.decor.filter((d) => ids.includes(d.id) && canRemoveDecor(v, d)).map((d) => d.id);
  if (!ok.length) return 0;
  await tx(["decor"], "readwrite", (s) => ok.forEach((id) => s("decor").delete(id)));
  emit({ decor: state.decor.filter((d) => !ok.includes(d.id)) });
  return ok.length;
}

/* ---------------- 示範工具：模擬朋友互動 ---------------- */

function pickDemoFriend(): Friend {
  const list = state.friends.filter((f) => f.source === "demo");
  if (!list.length) throw new SocialError("NOT_FOUND", "目前沒有示範朋友，請先加回示範朋友");
  return list[Math.floor(Math.random() * list.length)];
}

/** 模擬某位示範朋友在「我最新的一筆收藏」留言 */
export async function simulateDemoComment(): Promise<{ friend: Friend; food: FoodRecord }> {
  const me = requireMe();
  const food = getFoodState().foods[0];
  if (!food) throw new SocialError("NOT_FOUND", "你還沒有任何收藏，先拍一道美食吧");
  const friend = pickDemoFriend();
  const text = DEMO_REPLIES[Math.floor(Math.random() * DEMO_REPLIES.length)];
  await insertComment({ id: newId(), ownerId: me.id, foodId: food.id, authorId: friend.id, text, createdAt: Date.now() });
  return { friend, food };
}

/** 模擬某位示範朋友在「我的圖鑑第 1 頁」貼一張貼圖 */
export async function simulateDemoSticker(): Promise<Friend> {
  const me = requireMe();
  if (!getFoodState().foods.length) throw new SocialError("NOT_FOUND", "你還沒有任何收藏，圖鑑還沒有頁面");
  const friend = pickDemoFriend();
  const key = DEMO_STICKER_KEYS[Math.floor(Math.random() * DEMO_STICKER_KEYS.length)];
  await insertDecor({
    id: newId(),
    surface: albumSurface(me.id, 0),
    ownerId: me.id,
    authorId: friend.id,
    kind: "sticker",
    data: { ref: { type: "builtin", key }, x: 0.2 + Math.random() * 0.6, y: 0.15 + Math.random() * 0.7, size: 0.18, rot: Math.round(Math.random() * 30 - 15) },
    createdAt: nextTs(),
  });
  return friend;
}

/* ---------------- 顯示用 ---------------- */

export interface Person {
  id: string;
  name: string;
  color: string;
  photoUrl: string | null;
  isMe: boolean;
  isDemo: boolean;
  known: boolean;
}

let photoCache: { blob: Blob; url: string } | null = null;
export function myPhotoUrl(me: Profile | null): string | null {
  if (!me?.photo) return null;
  if (photoCache?.blob === me.photo) return photoCache.url;
  if (photoCache) URL.revokeObjectURL(photoCache.url);
  photoCache = { blob: me.photo, url: URL.createObjectURL(me.photo) };
  return photoCache.url;
}

export function personById(id: string, s: SocialState = state): Person {
  if (s.me && id === s.me.id) return { id, name: s.me.name, color: s.me.avatar.color, photoUrl: myPhotoUrl(s.me), isMe: true, isDemo: false, known: true };
  const f = s.friends.find((x) => x.id === id);
  if (f) return { id, name: f.name, color: f.avatar.color, photoUrl: null, isMe: false, isDemo: f.source === "demo", known: true };
  const demo = DEMO_FRIENDS.find((x) => x.id === id);
  return { id, name: demo?.name ?? "已移除的朋友", color: demo?.color ?? "#7a6f66", photoUrl: null, isMe: false, isDemo: !!demo, known: false };
}

const imgCache = new Map<string, { key: Blob | string; url: string }>();
export function friendFoodUrl(f: FriendFood): string {
  const key = f.image.kind === "svg" ? f.image.svg : f.image.blob;
  const hit = imgCache.get(f.id);
  if (hit && hit.key === key) return hit.url;
  if (hit && typeof hit.key !== "string") URL.revokeObjectURL(hit.url);
  const url = f.image.kind === "svg" ? svgDataUrl(f.image.svg) : URL.createObjectURL(f.image.blob);
  imgCache.set(f.id, { key, url });
  return url;
}

/** 測試用 */
export function __resetSocialForTests() {
  state = { ...EMPTY };
  initPromise = null;
  imgCache.clear();
  photoCache = null;
}

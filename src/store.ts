import { useEffect, useState } from "preact/hooks";
import { deleteFood, getAllFoods, putFood } from "./db";
import {
  NAME_MAX,
  NOTE_MAX,
  TAG_MAX,
  isTaste,
  type EditableFields,
  type FoodRecord,
  type NewFood,
} from "./types";

export interface StoreState {
  ready: boolean;
  foods: FoodRecord[]; // 新→舊
  error: string | null;
}

let state: StoreState = { ready: false, foods: [], error: null };
const listeners = new Set<() => void>();
const urlCache = new Map<string, { blob: Blob; url: string }>();
let justAddedId: string | null = null;

function emit(next: Partial<StoreState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

const byNewest = (a: FoodRecord, b: FoodRecord) => b.createdAt - a.createdAt;

export function newId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  // 非安全環境（例如 http 區網）沒有 randomUUID
  const bytes = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export class ValidationError extends Error {
  constructor(
    public field: "name" | "note" | "tags" | "location" | "taste",
    message: string,
  ) {
    super(message);
    this.name = "ValidationError";
  }
}

export function normalizeName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new ValidationError("name", "請輸入食物名稱");
  if ([...name].length > NAME_MAX) throw new ValidationError("name", `名稱最多 ${NAME_MAX} 個字`);
  return name;
}

function normalizeTags(tags: string[]): string[] {
  const out: string[] = [];
  for (const t of tags) {
    const v = t.trim();
    if (v && !out.includes(v) && [...v].length <= TAG_MAX) out.push(v);
  }
  return out.slice(0, 12);
}

function assertLocation(loc: FoodRecord["location"]) {
  if (
    !Number.isFinite(loc.lat) ||
    !Number.isFinite(loc.lng) ||
    Math.abs(loc.lat) > 90 ||
    Math.abs(loc.lng) > 180
  ) {
    throw new ValidationError("location", "位置座標不正確");
  }
}

export async function initStore(): Promise<void> {
  try {
    const foods = (await getAllFoods()).sort(byNewest);
    emit({ ready: true, foods, error: null });
  } catch (e) {
    emit({ ready: true, foods: [], error: (e as Error).message });
  }
}

/** 寫入資料庫成功後才更新畫面，所以畫面上看到的一定是已存下來的資料。 */
export async function addFood(input: NewFood): Promise<FoodRecord> {
  const name = normalizeName(input.name);
  if ([...input.note].length > NOTE_MAX) throw new ValidationError("note", `備註最多 ${NOTE_MAX} 字`);
  assertLocation(input.location);
  if (input.taste !== undefined && !isTaste(input.taste)) throw new ValidationError("taste", "好不好吃只能是「好吃」或「不好吃」");
  const now = Date.now();
  const rec: FoodRecord = {
    ...input,
    id: newId(),
    name,
    tags: normalizeTags(input.tags),
    note: input.note.trim(),
    createdAt: now,
    updatedAt: now,
  };
  await putFood(rec);
  justAddedId = rec.id;
  emit({ foods: [rec, ...state.foods].sort(byNewest) });
  return rec;
}

export async function updateFood(id: string, patch: Partial<EditableFields>): Promise<FoodRecord> {
  const cur = state.foods.find((f) => f.id === id);
  if (!cur) throw new Error("找不到這筆食物（可能已被刪除）");
  const next: FoodRecord = { ...cur, updatedAt: Date.now() };
  if (patch.name !== undefined) next.name = normalizeName(patch.name);
  if (patch.category !== undefined) next.category = patch.category;
  if (patch.tags !== undefined) next.tags = normalizeTags(patch.tags);
  if (patch.note !== undefined) {
    if ([...patch.note].length > NOTE_MAX) throw new ValidationError("note", `備註最多 ${NOTE_MAX} 字`);
    next.note = patch.note.trim();
  }
  if (patch.location !== undefined) {
    assertLocation(patch.location);
    next.location = patch.location;
  }
  if (patch.taste !== undefined) {
    if (patch.taste === null) delete next.taste;
    else if (isTaste(patch.taste)) next.taste = patch.taste;
    else throw new ValidationError("taste", "好不好吃只能是「好吃」或「不好吃」");
  }
  await putFood(next);
  emit({ foods: state.foods.map((f) => (f.id === id ? next : f)) });
  return next;
}

export async function replaceCutout(
  id: string,
  cutout: Blob,
  size: { w: number; h: number },
): Promise<FoodRecord> {
  const cur = state.foods.find((f) => f.id === id);
  if (!cur) throw new Error("找不到這筆食物（可能已被刪除）");
  const next: FoodRecord = { ...cur, cutout, cutoutW: size.w, cutoutH: size.h, updatedAt: Date.now() };
  await putFood(next);
  emit({ foods: state.foods.map((f) => (f.id === id ? next : f)) });
  return next;
}

export async function removeFood(id: string): Promise<void> {
  await deleteFood(id);
  const cached = urlCache.get(id);
  if (cached) {
    URL.revokeObjectURL(cached.url);
    urlCache.delete(id);
  }
  emit({ foods: state.foods.filter((f) => f.id !== id) });
}

export function getFoodById(id: string): FoodRecord | undefined {
  return state.foods.find((f) => f.id === id);
}

export function getState(): StoreState {
  return state;
}

/** 取得去背圖的 object URL；blob 換了就自動換新並釋放舊的。 */
export function cutoutUrl(f: FoodRecord): string {
  const hit = urlCache.get(f.id);
  if (hit && hit.blob === f.cutout) return hit.url;
  if (hit) URL.revokeObjectURL(hit.url);
  const url = URL.createObjectURL(f.cutout);
  urlCache.set(f.id, { blob: f.cutout, url });
  return url;
}

/** 剛新增的食物 id（只取一次），供地圖顯示「找到新美食」。 */
export function consumeJustAdded(): FoodRecord | undefined {
  const id = justAddedId;
  justAddedId = null;
  return id ? getFoodById(id) : undefined;
}

/** 非 hook 的訂閱（獎勵系統用）；回傳取消訂閱函式。 */
export function subscribe(fn: (s: StoreState) => void): () => void {
  const l = () => fn(state);
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useFoods(): StoreState {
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

/** 測試用：重置記憶體狀態（不動資料庫），模擬重新載入頁面。 */
export function __resetStoreForTests() {
  urlCache.clear();
  justAddedId = null;
  state = { ready: false, foods: [], error: null };
}

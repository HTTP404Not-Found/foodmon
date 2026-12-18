/**
 * 交友資料的本機資料庫（IndexedDB：yum-catch-social）。
 * 和食物收藏（food-dex）、任務獎勵（food-dex-rewards）分開：這裡壞掉或被清掉，不會影響收藏與點數。
 */
import { SocialError } from "./identity";

export const SOCIAL_DB = "yum-catch-social";
/** v2：加入每月票選（votes：我的、fvotes：朋友的、recs：站內推薦） */
const VERSION = 2;
export type StoreName = "kv" | "friends" | "ffoods" | "comments" | "decor" | "votes" | "fvotes" | "recs";

let dbPromise: Promise<IDBDatabase> | null = null;

export function openSocialDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new SocialError("DB", "此瀏覽器無法使用本機資料庫"));
      return;
    }
    const req = indexedDB.open(SOCIAL_DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv", { keyPath: "k" });
      if (!db.objectStoreNames.contains("friends")) db.createObjectStore("friends", { keyPath: "id" });
      if (!db.objectStoreNames.contains("ffoods")) db.createObjectStore("ffoods", { keyPath: "id" }).createIndex("ownerId", "ownerId");
      if (!db.objectStoreNames.contains("comments")) db.createObjectStore("comments", { keyPath: "id" }).createIndex("ownerId", "ownerId");
      if (!db.objectStoreNames.contains("decor")) db.createObjectStore("decor", { keyPath: "id" }).createIndex("surface", "surface");
      if (!db.objectStoreNames.contains("votes")) db.createObjectStore("votes", { keyPath: "monthKey" });
      if (!db.objectStoreNames.contains("fvotes")) db.createObjectStore("fvotes", { keyPath: "id" }).createIndex("ownerId", "ownerId");
      if (!db.objectStoreNames.contains("recs")) db.createObjectStore("recs", { keyPath: "id" });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(new SocialError("DB", req.error?.message ?? "無法開啟交友資料庫"));
    req.onblocked = () => reject(new SocialError("DB", "交友資料庫被其他分頁佔用，請關閉其他分頁後重試"));
  }).catch((e) => {
    dbPromise = null;
    throw e;
  });
  return dbPromise;
}

export async function closeSocialDb(): Promise<void> {
  if (!dbPromise) return;
  const db = await dbPromise.catch(() => null);
  db?.close();
  dbPromise = null;
}

function wrap(e: unknown): SocialError {
  if (e instanceof SocialError) return e;
  const err = e as { name?: string; message?: string };
  if (err?.name === "QuotaExceededError") return new SocialError("DB", "裝置儲存空間不足");
  return new SocialError("DB", err?.message ?? "交友資料庫發生錯誤");
}

/** 一個交易內做多件事；以交易完成（oncomplete）為準 */
export async function tx<T = void>(stores: StoreName[], mode: IDBTransactionMode, work: (get: (s: StoreName) => IDBObjectStore) => T | void): Promise<T> {
  const db = await openSocialDb();
  return new Promise<T>((resolve, reject) => {
    try {
      const t = db.transaction(stores, mode);
      let out: T;
      const r = work((s) => t.objectStore(s));
      if (r !== undefined) out = r as T;
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(wrap(t.error));
      t.onabort = () => reject(wrap(t.error));
    } catch (e) {
      reject(wrap(e));
    }
  });
}

export async function getAll<T>(store: StoreName): Promise<T[]> {
  const db = await openSocialDb();
  return new Promise<T[]>((resolve, reject) => {
    try {
      const q = db.transaction(store).objectStore(store).getAll();
      q.onsuccess = () => resolve(q.result as T[]);
      q.onerror = () => reject(wrap(q.error));
    } catch (e) {
      reject(wrap(e));
    }
  });
}

export async function getKv<T>(k: string): Promise<T | undefined> {
  const db = await openSocialDb();
  return new Promise<T | undefined>((resolve, reject) => {
    try {
      const q = db.transaction("kv").objectStore("kv").get(k);
      q.onsuccess = () => resolve((q.result as { v: T } | undefined)?.v);
      q.onerror = () => reject(wrap(q.error));
    } catch (e) {
      reject(wrap(e));
    }
  });
}

export const putKv = (k: string, v: unknown) => tx(["kv"], "readwrite", (s) => void s("kv").put({ k, v }));

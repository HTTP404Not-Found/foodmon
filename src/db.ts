import type { FoodRecord } from "./types";

const DB_NAME = "food-dex";
const STORE = "foods";
const VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

export class DbError extends Error {
  constructor(
    public code: "UNAVAILABLE" | "QUOTA" | "FAILED",
    message: string,
  ) {
    super(message);
    this.name = "DbError";
  }
}

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new DbError("UNAVAILABLE", "此瀏覽器無法使用本機資料庫（IndexedDB）"));
      return;
    }
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const s = db.createObjectStore(STORE, { keyPath: "id" });
        s.createIndex("createdAt", "createdAt");
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(new DbError("UNAVAILABLE", req.error?.message ?? "無法開啟本機資料庫"));
    req.onblocked = () => reject(new DbError("UNAVAILABLE", "本機資料庫被其他分頁佔用，請關閉其他分頁後重試"));
  }).catch((e) => {
    dbPromise = null;
    throw e;
  });
  return dbPromise;
}

/** 測試用：關閉連線，模擬「重新啟動」。 */
export async function closeDb(): Promise<void> {
  if (!dbPromise) return;
  const db = await dbPromise.catch(() => null);
  db?.close();
  dbPromise = null;
}

function wrap(e: unknown): DbError {
  if (e instanceof DbError) return e;
  const err = e as { name?: string; message?: string };
  if (err?.name === "QuotaExceededError") return new DbError("QUOTA", "裝置儲存空間不足，無法儲存");
  return new DbError("FAILED", err?.message ?? "本機資料庫發生錯誤");
}

/** 以交易完成（durable）為準，而不是 request 成功。 */
async function run<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    let result: T;
    try {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      req.onsuccess = () => {
        result = req.result;
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(wrap(tx.error));
      tx.onabort = () => reject(wrap(tx.error));
    } catch (e) {
      reject(wrap(e));
    }
  });
}

export const putFood = (rec: FoodRecord) => run("readwrite", (s) => s.put(rec)).then(() => undefined);
export const getFood = (id: string) => run<FoodRecord | undefined>("readonly", (s) => s.get(id));
export const getAllFoods = () => run<FoodRecord[]>("readonly", (s) => s.getAll());
export const deleteFood = (id: string) => run("readwrite", (s) => s.delete(id)).then(() => undefined);
export const clearAllFoods = () => run("readwrite", (s) => s.clear()).then(() => undefined);

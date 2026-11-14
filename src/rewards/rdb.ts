import { RewardsError } from "./types";

/**
 * 獎勵資料庫（與食物資料庫 food-dex 完全分開）。
 * 所有寫入都走 txn()：同一個交易內的任何失敗都會整個回滾。
 */

const DB_NAME = "food-dex-rewards";
const VERSION = 1;

export const STORES = ["events", "ledger", "achievements", "redemptions", "meta"] as const;
export type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;

export function openRdb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new RewardsError("DB_UNAVAILABLE", "此瀏覽器無法使用本機資料庫（IndexedDB）"));
      return;
    }
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("events")) {
        const s = db.createObjectStore("events", { keyPath: "foodId" });
        s.createIndex("dayKey", "dayKey");
      }
      if (!db.objectStoreNames.contains("ledger")) {
        const s = db.createObjectStore("ledger", { keyPath: "seq" });
        s.createIndex("idem", "idem", { unique: true });
      }
      if (!db.objectStoreNames.contains("achievements")) db.createObjectStore("achievements", { keyPath: "id" });
      if (!db.objectStoreNames.contains("redemptions")) {
        const s = db.createObjectStore("redemptions", { keyPath: "id" });
        s.createIndex("code", "code", { unique: true });
        s.createIndex("rewardId", "rewardId");
      }
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () =>
      reject(new RewardsError("DB_UNAVAILABLE", req.error?.message ?? "無法開啟獎勵資料庫"));
    req.onblocked = () => reject(new RewardsError("DB_UNAVAILABLE", "獎勵資料庫被其他分頁佔用，請關閉其他分頁後重試"));
  }).catch((e) => {
    dbPromise = null;
    throw e;
  });
  return dbPromise;
}

export async function closeRdb(): Promise<void> {
  if (!dbPromise) return;
  const db = await dbPromise.catch(() => null);
  db?.close();
  dbPromise = null;
}

/** 測試用：整個刪除獎勵資料庫（含結構）。 */
export async function deleteRdb(): Promise<void> {
  await closeRdb();
  await new Promise<void>((resolve, reject) => {
    const r = indexedDB.deleteDatabase(DB_NAME);
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
    r.onblocked = () => resolve();
  });
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export interface Store {
  get<T>(key: IDBValidKey): Promise<T | undefined>;
  getAll<T>(): Promise<T[]>;
  put(value: unknown): Promise<void>;
  /** 只新增；主鍵或唯一索引重複會失敗 */
  add(value: unknown): Promise<void>;
  getByIndex<T>(index: string, key: IDBValidKey): Promise<T | undefined>;
  getAllByIndex<T>(index: string, key: IDBValidKey): Promise<T[]>;
  /** 主鍵最大的那一筆 */
  last<T>(): Promise<T | undefined>;
  clear(): Promise<void>;
}

function wrapStore(s: IDBObjectStore): Store {
  return {
    get: (k) => req(s.get(k)),
    getAll: () => req(s.getAll()),
    put: async (v) => {
      await req(s.put(v));
    },
    add: async (v) => {
      await req(s.add(v));
    },
    getByIndex: (i, k) => req(s.index(i).get(k)),
    getAllByIndex: (i, k) => req(s.index(i).getAll(k)),
    last: () =>
      new Promise((resolve, reject) => {
        const c = s.openCursor(null, "prev");
        c.onsuccess = () => resolve(c.result ? c.result.value : undefined);
        c.onerror = () => reject(c.error);
      }),
    clear: async () => {
      await req(s.clear());
    },
  };
}

export type Tx = { [K in StoreName]: Store };

function mapDbError(e: unknown): Error {
  if (e instanceof RewardsError) return e;
  const err = e as { name?: string; message?: string } | null;
  if (err?.name === "QuotaExceededError") return new RewardsError("DB_QUOTA", "裝置儲存空間不足，操作未完成");
  if (err?.name === "ConstraintError") return new RewardsError("DB_FAILED", "資料重複，操作未完成");
  return new RewardsError("DB_FAILED", err?.message ?? "獎勵資料庫發生錯誤");
}

/** 測試用：在交易的指定位置丟錯，驗證「全部回滾」。 */
let faultHook: ((point: string) => void) | null = null;
export function __setFaultHook(fn: ((point: string) => void) | null) {
  faultHook = fn;
}
export function fault(point: string) {
  faultHook?.(point);
}

/**
 * 在單一 IndexedDB 交易內執行 work。work 內只能 await 本模組的 Store 方法
 * （不要 await 網路、計時器或其他非 IDB 的非同步工作，否則交易會提前結束）。
 * work 丟出任何錯誤 → 整個交易 abort，已寫入的內容全部回滾。
 */
export async function txn<T>(names: readonly StoreName[], mode: IDBTransactionMode, work: (tx: Tx) => Promise<T>): Promise<T> {
  const db = await openRdb();
  return new Promise<T>((resolve, reject) => {
    let result: T;
    let settled = false;
    let failure: unknown = null;
    const tx = db.transaction([...names], mode);
    const stores = {} as Tx;
    for (const n of names) stores[n] = wrapStore(tx.objectStore(n));
    const fail = (e: unknown) => {
      if (settled) return;
      settled = true;
      reject(mapDbError(e));
    };
    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      if (failure) reject(mapDbError(failure));
      else resolve(result);
    };
    tx.onabort = () => fail(failure ?? tx.error ?? new Error("交易已中止"));
    tx.onerror = () => {
      failure = failure ?? tx.error;
    };
    work(stores).then(
      (r) => {
        result = r;
      },
      (e) => {
        failure = e;
        try {
          tx.abort();
        } catch {
          /* 交易已結束 */
        }
        fail(e);
      },
    );
  });
}

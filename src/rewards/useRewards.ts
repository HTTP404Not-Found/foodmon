import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { loadSnapshot, type Snapshot } from "./snapshot";
import { RewardsError } from "./types";

const listeners = new Set<() => void>();
let cache: Snapshot | null = null;

/** 任何獎勵資料變動後呼叫，所有畫面（含導覽列徽章）會重新載入。 */
export function notifyRewardsChanged() {
  listeners.forEach((l) => l());
}
export const lastSnapshot = () => cache;

export function errMsg(e: unknown): string {
  if (e instanceof RewardsError) return e.message;
  return "操作失敗，點數與資料沒有變動，請再試一次";
}

export interface SnapshotState {
  snap: Snapshot | null;
  error: string | null;
  loading: boolean;
  reload(): void;
}

export function useSnapshot(): SnapshotState {
  const [snap, setSnap] = useState<Snapshot | null>(cache);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!cache);
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const s = await loadSnapshot();
      cache = s;
      if (mine === seq.current) {
        setSnap(s);
        setError(null);
      }
    } catch (e) {
      if (mine === seq.current) setError(e instanceof RewardsError ? e.message : "無法讀取任務與獎勵資料");
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    listeners.add(reload);
    // 每 30 秒與切回頁面時重新整理：跨過午夜 00:00 時，任務會自動換日
    const timer = setInterval(reload, 30_000);
    const onVis = () => {
      if (!document.hidden) void reload();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      listeners.delete(reload);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [reload]);

  return { snap, error, loading, reload };
}

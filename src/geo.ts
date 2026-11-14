export type GeoErrorKind = "insecure" | "unsupported" | "denied" | "unavailable" | "timeout";

export class GeoError extends Error {
  constructor(
    public kind: GeoErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "GeoError";
  }
}

export interface Fix {
  lat: number;
  lng: number;
  accuracy: number;
  at: number;
}

export type AccuracyLevel = "good" | "fair" | "poor";

/** ≤50 m 良好；≤150 m 普通；其餘視為「精度不足」。 */
export const ACCURACY_GOOD_M = 50;
export const ACCURACY_FAIR_M = 150;

export function classifyAccuracy(meters: number | null | undefined): AccuracyLevel {
  if (meters == null || !Number.isFinite(meters)) return "poor";
  if (meters <= ACCURACY_GOOD_M) return "good";
  if (meters <= ACCURACY_FAIR_M) return "fair";
  return "poor";
}

export function geoErrorMessage(kind: GeoErrorKind): string {
  switch (kind) {
    case "insecure":
      return "目前不是 HTTPS 安全連線，瀏覽器不允許使用定位。請改用 HTTPS 網址開啟。";
    case "unsupported":
      return "這個瀏覽器不支援定位功能。";
    case "denied":
      return "定位權限被拒絕。請到瀏覽器／系統設定開啟本網站的定位權限，或改用手動選點。";
    case "unavailable":
      return "目前無法取得位置（可能在室內或定位服務未開啟）。可重試，或改用手動選點。";
    case "timeout":
      return "定位逾時，沒有取得位置。可重試，或改用手動選點。";
  }
}

export interface LocateHandlers {
  /** final=true 代表定位已結束（達到足夠精度或到時間），之後不會再回呼 */
  onFix(fix: Fix, final: boolean): void;
  onError(err: GeoError): void;
}

export interface LocateOptions {
  /** 最長等待時間 */
  maxMs?: number;
  /** 精度達此值（公尺）就提早結束 */
  goodEnoughM?: number;
}

/**
 * 以 watchPosition 取一段時間內「最準」的定位，並隨時回報目前最佳結果。
 * 回傳 stop()。
 */
export function locate(handlers: LocateHandlers, opts: LocateOptions = {}): () => void {
  const maxMs = opts.maxMs ?? 12000;
  const goodEnoughM = opts.goodEnoughM ?? 30;
  const g = (globalThis as { navigator?: Navigator }).navigator?.geolocation;

  if (!(globalThis as { isSecureContext?: boolean }).isSecureContext) {
    queueMicrotask(() => handlers.onError(new GeoError("insecure", geoErrorMessage("insecure"))));
    return () => {};
  }
  if (!g) {
    queueMicrotask(() => handlers.onError(new GeoError("unsupported", geoErrorMessage("unsupported"))));
    return () => {};
  }

  let best: Fix | null = null;
  let done = false;
  let watchId: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const stop = () => {
    done = true;
    if (watchId != null) g.clearWatch(watchId);
    if (timer) clearTimeout(timer);
  };
  const fail = (kind: GeoErrorKind) => {
    if (done) return;
    stop();
    handlers.onError(new GeoError(kind, geoErrorMessage(kind)));
  };
  const finish = () => {
    if (done) return;
    if (best) {
      stop();
      handlers.onFix(best, true);
    } else {
      fail("timeout");
    }
  };

  watchId = g.watchPosition(
    (pos) => {
      if (done) return;
      const fix: Fix = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        at: pos.timestamp || Date.now(),
      };
      if (!best || fix.accuracy <= best.accuracy) best = fix;
      if (best.accuracy <= goodEnoughM) {
        stop();
        handlers.onFix(best, true);
      } else {
        handlers.onFix(best, false);
      }
    },
    (err) => {
      if (done) return;
      if (err.code === 1) fail("denied");
      else if (err.code === 2) {
        // 暫時抓不到：若已有結果就沿用，否則等到逾時再判定
        if (!best) fail("unavailable");
      } else if (best) finish();
      else fail("timeout");
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: maxMs },
  );
  timer = setTimeout(finish, maxMs);
  return stop;
}

/** 目前定位權限是否「已授權」（不會跳出詢問）。不支援 Permissions API 時回傳 false。 */
export async function isGeoGranted(): Promise<boolean> {
  try {
    const p = await navigator.permissions?.query({ name: "geolocation" as PermissionName });
    return p?.state === "granted";
  } catch {
    return false;
  }
}

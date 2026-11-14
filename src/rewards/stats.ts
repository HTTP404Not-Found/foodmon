import { RULES } from "./config";
import { addDays } from "./time";
import type { EventRec, InvalidReason } from "./types";

/** 純函式：從事件推導所有任務/成就進度。不碰資料庫，方便單元測試。 */

export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

const byTime = (a: EventRec, b: EventRec) => a.at - b.at || (a.foodId < b.foodId ? -1 : 1);

export interface Candidate {
  dayKey: string;
  nameKey: string;
  imageHash: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  source: "gps" | "manual";
  coverage: number | null;
}

export interface Judgement {
  valid: boolean;
  invalidReason: InvalidReason | null;
  newName: boolean;
  gpsOk: boolean;
}

export function isGpsOk(source: "gps" | "manual", accuracy: number | null): boolean {
  return source === "gps" && accuracy != null && Number.isFinite(accuracy) && accuracy <= RULES.place.gpsMaxAccuracyM;
}

/**
 * 判定一筆新事件是否為「有效收藏」。規則依序檢查，第一個不符合的原因會被記錄：
 * 1. 去背占比異常（主體太小／幾乎整張）  2. 與先前任何一筆是同一張照片
 * 3. 同名稱＋100 m 內＋同一天  4. 超過每日有效收藏上限（回填的舊資料不套用）
 */
export function judge(c: Candidate, prior: readonly EventRec[], legacy: boolean): Judgement {
  const v = RULES.valid;
  const gpsOk = isGpsOk(c.source, c.accuracy);
  let reason: InvalidReason | null = null;
  if (c.coverage != null && (c.coverage < v.coverageMin || c.coverage > v.coverageMax)) reason = "coverage";
  else if (prior.some((e) => e.imageHash === c.imageHash)) reason = "dup-image";
  else if (
    prior.some(
      (e) =>
        e.valid && e.dayKey === c.dayKey && e.nameKey === c.nameKey && distanceM(e, c) <= v.dupPlaceRadiusM,
    )
  )
    reason = "dup-name-place-day";
  else if (!legacy && prior.filter((e) => e.valid && e.dayKey === c.dayKey).length >= v.dailyValidCap)
    reason = "daily-cap";
  const valid = reason === null;
  const newName = valid && !prior.some((e) => e.valid && e.nameKey === c.nameKey);
  return { valid, invalidReason: reason, newName, gpsOk };
}

/** 依時間順序，計算有多少個「彼此相距 ≥ minM」的地點。 */
export function countDistinctPlaces(events: readonly EventRec[], minM = RULES.place.distinctMinDistanceM): number {
  const anchors: EventRec[] = [];
  for (const e of [...events].sort(byTime)) {
    if (!e.valid || !e.gpsOk) continue;
    if (anchors.every((a) => distanceM(a, e) >= minM)) anchors.push(e);
  }
  return anchors.length;
}

export interface DayStats {
  validCount: number;
  newNames: number;
  distinctPlaces: number;
}

export function dayStats(events: readonly EventRec[], dayKey: string): DayStats {
  const today = events.filter((e) => e.dayKey === dayKey);
  const valid = today.filter((e) => e.valid);
  return {
    validCount: valid.length,
    newNames: valid.filter((e) => e.newName).length,
    distinctPlaces: countDistinctPlaces(today),
  };
}

/** 最長連續天數（每天至少 1 筆有效收藏）。 */
export function longestStreak(events: readonly EventRec[]): number {
  const days = [...new Set(events.filter((e) => e.valid).map((e) => e.dayKey))].sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of days) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    if (run > best) best = run;
    prev = d;
  }
  return best;
}

/** 目前連續天數：從今天（或昨天，若今天還沒記錄）往回數。 */
export function currentStreak(events: readonly EventRec[], today: string): number {
  const days = new Set(events.filter((e) => e.valid).map((e) => e.dayKey));
  let d = days.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (days.has(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

export interface TotalStats {
  validTotal: number;
  distinctNamesTotal: number;
  distinctPlacesTotal: number;
  streakDays: number;
}

export function totalStats(events: readonly EventRec[]): TotalStats {
  const valid = events.filter((e) => e.valid);
  return {
    validTotal: valid.length,
    distinctNamesTotal: valid.filter((e) => e.newName).length,
    distinctPlacesTotal: countDistinctPlaces(events),
    streakDays: longestStreak(events),
  };
}

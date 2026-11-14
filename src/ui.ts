import { useEffect, useState } from "preact/hooks";

export interface ToastItem {
  id: number;
  msg: string;
  kind: "info" | "ok" | "error";
}

let toasts: ToastItem[] = [];
let nextId = 1;
/** 同時最多顯示幾則提示；連續觸發時只留最新的，避免蓋住畫面（任務／成就提示不應打斷操作） */
const MAX_VISIBLE = 3;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function toast(msg: string, kind: ToastItem["kind"] = "info", ms = 3200) {
  const t: ToastItem = { id: nextId++, msg, kind };
  toasts = [...toasts, t].slice(-MAX_VISIBLE);
  emit();
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== t.id);
    emit();
  }, ms);
}

export function useToasts(): ToastItem[] {
  const [list, setList] = useState(toasts);
  useEffect(() => {
    const l = () => setList(toasts);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return list;
}

export function formatDate(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function formatCoord(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

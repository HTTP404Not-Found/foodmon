import { newId } from "../store";
import { AVATAR_COLORS, NAME_MAX_SOCIAL, type Friend, type Profile } from "./types";

/**
 * 免註冊身分與邀請連結。
 *
 * 邀請連結長這樣：<App 網址>#/invite/<代碼>
 * 代碼＝base64url(JSON {v, id, h, n, c})，只帶「讓對方認得你」的最少資料：
 * id、短代碼、名字、頭像底色。不帶照片、不帶位置、不帶任何收藏。
 * 連結內容來自外部（任何人都能改），所以解碼時每個欄位都要驗證。
 */

export class SocialError extends Error {
  constructor(
    public code: "BAD_INVITE" | "SELF" | "NAME" | "COMMENT" | "DECOR" | "FORBIDDEN" | "NOT_FOUND" | "DB",
    message: string,
  ) {
    super(message);
    this.name = "SocialError";
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE_RE = /^[a-z0-9][a-z0-9-]{2,23}$/;
const COLOR_RE = /^#[0-9a-f]{6}$/i;
/** 不會混淆的字元（去掉 0/o、1/l/i） */
const HANDLE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

function randInt(n: number): number {
  const c = globalThis.crypto;
  if (c?.getRandomValues) {
    const a = new Uint32Array(1);
    c.getRandomValues(a);
    return a[0] % n;
  }
  return Math.floor(Math.random() * n);
}

export function newHandle(): string {
  let s = "yc-";
  for (let i = 0; i < 6; i++) s += HANDLE_ALPHABET[randInt(HANDLE_ALPHABET.length)];
  return s;
}

/** 名字：去頭尾空白、合併連續空白、移除控制字元；1～20 個字 */
export function normalizeSocialName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  const name = String(raw ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, "").trim().replace(/\s+/g, " ");
  if (!name) throw new SocialError("NAME", "請輸入名字");
  if ([...name].length > NAME_MAX_SOCIAL) throw new SocialError("NAME", `名字最多 ${NAME_MAX_SOCIAL} 個字`);
  return name;
}

export function isValidColor(c: unknown): c is string {
  return typeof c === "string" && COLOR_RE.test(c);
}

/** 頭像上顯示的字：名字的第一個字（英文轉大寫） */
export function initialOf(name: string): string {
  const first = [...(name ?? "").trim()][0] ?? "?";
  return first.toUpperCase();
}

export function createProfile(now = Date.now()): Profile {
  return {
    id: newId(),
    handle: newHandle(),
    name: `Yum 玩家 ${String(1000 + randInt(9000))}`,
    avatar: { color: AVATAR_COLORS[randInt(AVATAR_COLORS.length)] },
    createdAt: now,
  };
}

/* ---------------- base64url（支援中文） ---------------- */

function toB64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64Url(code: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(code)) throw new SocialError("BAD_INVITE", "邀請連結格式不正確");
  const b64 = code.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((code.length + 3) % 4);
  let bin: string;
  try {
    bin = atob(b64);
  } catch {
    throw new SocialError("BAD_INVITE", "邀請連結格式不正確");
  }
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new SocialError("BAD_INVITE", "邀請連結格式不正確");
  }
}

export interface InviteInfo {
  id: string;
  handle: string;
  name: string;
  color: string;
}

/** 代碼長度上限：正常的邀請代碼約 150～250 字元 */
export const INVITE_CODE_MAX = 600;

export function encodeInvite(p: Pick<Profile, "id" | "handle" | "name" | "avatar">): string {
  return toB64Url(JSON.stringify({ v: 1, id: p.id, h: p.handle, n: p.name, c: p.avatar.color }));
}

export function decodeInvite(code: string): InviteInfo {
  const c = String(code ?? "").trim();
  if (!c) throw new SocialError("BAD_INVITE", "沒有邀請代碼");
  if (c.length > INVITE_CODE_MAX) throw new SocialError("BAD_INVITE", "邀請連結太長，可能被修改過");
  let obj: unknown;
  try {
    obj = JSON.parse(fromB64Url(c));
  } catch (e) {
    if (e instanceof SocialError) throw e;
    throw new SocialError("BAD_INVITE", "邀請連結內容無法讀取");
  }
  const o = obj as Record<string, unknown>;
  if (!o || typeof o !== "object" || o.v !== 1) throw new SocialError("BAD_INVITE", "不支援的邀請連結版本");
  if (typeof o.id !== "string" || !UUID_RE.test(o.id)) throw new SocialError("BAD_INVITE", "邀請連結缺少有效的使用者編號");
  if (typeof o.h !== "string" || !HANDLE_RE.test(o.h)) throw new SocialError("BAD_INVITE", "邀請連結的代碼不正確");
  let name: string;
  try {
    name = normalizeSocialName(String(o.n ?? ""));
  } catch {
    throw new SocialError("BAD_INVITE", "邀請連結的名字不正確");
  }
  const color = isValidColor(o.c) ? o.c.toLowerCase() : AVATAR_COLORS[0];
  return { id: o.id.toLowerCase(), handle: o.h, name, color };
}

/** 把整個網址、#/invite/…、或單純代碼都轉成代碼 */
export function extractInviteCode(input: string): string {
  const s = String(input ?? "").trim();
  const m = /[#/]invite\/([A-Za-z0-9_-]+)/.exec(s);
  if (m) return m[1];
  return s;
}

/** 目前 App 網址（不含 hash）＋邀請路徑 */
export function inviteUrl(p: Pick<Profile, "id" | "handle" | "name" | "avatar">, base = `${location.origin}${location.pathname}`): string {
  return `${base}#/invite/${encodeInvite(p)}`;
}

export function friendFromInvite(info: InviteInfo, now = Date.now()): Friend {
  return { id: info.id, handle: info.handle, name: info.name, avatar: { color: info.color }, source: "invite", addedAt: now };
}

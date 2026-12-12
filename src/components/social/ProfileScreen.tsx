import qrcode from "qrcode-generator";
import { useEffect, useRef, useState } from "preact/hooks";
import { decodeImage, squareAvatar } from "../../image";
import { go } from "../../router";
import { initialOf, inviteUrl } from "../../social/identity";
import { myPhotoUrl, personById, setMyPhoto, updateMyColor, updateMyName, useSocial } from "../../social/store";
import { AVATAR_COLORS, NAME_MAX_SOCIAL, type Profile } from "../../social/types";
import { toast } from "../../ui";
import { Banner } from "../common";
import { IconBack, IconChevronRight, IconClose, IconDownload, IconImage, IconLink, IconQr, IconShare, IconUsers } from "../icons";
import { Avatar, errText } from "./parts";

export const APP_NAME = "Yum Catch";

function buildQr(text: string) {
  const qr = qrcode(0, "H"); // 高容錯：中間放頭像也掃得出來
  qr.addData(text);
  qr.make();
  return qr;
}

/** 邀請 QR（SVG）：中間是頭像 */
export function InviteQr({ url, me }: { url: string; me: Profile }) {
  const qr = buildQr(url);
  const n = qr.getModuleCount();
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  const size = n + 4;
  const mid = size / 2;
  const R = n * 0.13;
  const photo = myPhotoUrl(me);
  return (
    <svg class="invite-qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="邀請 QR Code" data-testid="invite-qr" shape-rendering="crispEdges">
      <rect width={size} height={size} rx="2" fill="#fff" />
      <path transform="translate(2 2)" d={d} fill="#134a5e" />
      <circle cx={mid} cy={mid} r={R + 0.8} fill="#fff" shape-rendering="geometricPrecision" />
      <clipPath id="qr-av">
        <circle cx={mid} cy={mid} r={R} />
      </clipPath>
      <circle cx={mid} cy={mid} r={R} fill={me.avatar.color} shape-rendering="geometricPrecision" />
      {photo ? (
        <image href={photo} x={mid - R} y={mid - R} width={R * 2} height={R * 2} clip-path="url(#qr-av)" preserveAspectRatio="xMidYMid slice" />
      ) : (
        <text x={mid} y={mid} dy="0.36em" text-anchor="middle" font-size={R * 1.1} font-weight="800" fill="#fff" font-family="system-ui,sans-serif">
          {initialOf(me.name)}
        </text>
      )}
    </svg>
  );
}

/** 「儲存 QR」：用 canvas 畫一張卡片（不靠 SVG 轉圖，照片也能畫進去） */
async function qrPng(url: string, me: Profile): Promise<Blob> {
  const qr = buildQr(url);
  const n = qr.getModuleCount();
  const W = 720;
  const H = 900;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#ffc94a");
  grad.addColorStop(1, "#ff9f43");
  g.fillStyle = grad;
  g.beginPath();
  g.roundRect(0, 0, W, H, 64);
  g.fill();
  const box = 560;
  const x0 = (W - box) / 2;
  const y0 = 80;
  g.fillStyle = "#fff";
  g.beginPath();
  g.roundRect(x0, y0, box, box, 36);
  g.fill();
  const cell = (box - 48) / n;
  g.fillStyle = "#134a5e";
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (qr.isDark(r, col)) g.fillRect(x0 + 24 + col * cell, y0 + 24 + r * cell, Math.ceil(cell), Math.ceil(cell));
  const cx = W / 2;
  const cy = y0 + box / 2;
  const R = n * 0.13 * cell;
  g.fillStyle = "#fff";
  g.beginPath();
  g.arc(cx, cy, R + 8, 0, Math.PI * 2);
  g.fill();
  g.save();
  g.beginPath();
  g.arc(cx, cy, R, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = me.avatar.color;
  g.fillRect(cx - R, cy - R, R * 2, R * 2);
  if (me.photo) {
    const d = await decodeImage(me.photo);
    g.drawImage(d.source, cx - R, cy - R, R * 2, R * 2);
    d.close();
  } else {
    g.fillStyle = "#fff";
    g.font = `800 ${Math.round(R * 1.1)}px system-ui, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(initialOf(me.name), cx, cy + 2);
  }
  g.restore();
  g.fillStyle = "#3b2a1e";
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.font = "800 46px system-ui, sans-serif";
  g.fillText(`Add me on ${APP_NAME}`, W / 2, 740);
  g.font = "600 34px system-ui, sans-serif";
  g.fillText(me.name, W / 2, 800);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("圖片產生失敗"))), "image/png"));
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 改用舊方法 */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/** 分享列：儲存 QR、複製連結、系統分享（含 LINE、IG 等已安裝的 App）、LINE */
export function ShareRow({ me, url }: { me: Profile; url: string }) {
  const text = `來 ${APP_NAME} 加我當朋友，一起收集美食！`;
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  async function save() {
    try {
      const b = await qrPng(url, me);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = "yum-catch-qr.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast("已儲存 QR Code 圖片", "ok");
    } catch (e) {
      toast(`無法儲存：${(e as Error).message}`, "error");
    }
  }
  async function copy() {
    const ok = await copyText(url);
    toast(ok ? "已複製邀請連結" : "無法自動複製，請長按連結手動複製", ok ? "ok" : "error");
  }
  async function share() {
    try {
      await navigator.share({ title: APP_NAME, text, url });
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast("分享失敗，請改用複製連結", "error");
    }
  }
  return (
    <div class="share-row" data-testid="share-row">
      <button class="share-btn" onClick={save} data-testid="share-save">
        <span class="share-ico">
          <IconDownload />
        </span>
        儲存 QR
      </button>
      <button class="share-btn" onClick={copy} data-testid="share-copy">
        <span class="share-ico">
          <IconLink />
        </span>
        複製連結
      </button>
      {canShare && (
        <button class="share-btn" onClick={share} data-testid="share-native">
          <span class="share-ico">
            <IconShare />
          </span>
          分享…
        </button>
      )}
      <a class="share-btn" href={`https://line.me/R/share?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noopener noreferrer" data-testid="share-line">
        <span class="share-ico line">LINE</span>
        LINE
      </a>
    </div>
  );
}

/** 我的檔案（#/me）：頭像、名字、邀請連結、QR Code */
export function ProfileScreen() {
  const s = useSocial();
  const me = s.me;
  const [name, setName] = useState(me?.name ?? "");
  const [nameErr, setNameErr] = useState("");
  const [showQr, setShowQr] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (me) setName(me.name);
  }, [me?.name]);

  if (!s.ready) return <section class="screen sub-screen"><p class="loading">載入中…</p></section>;
  if (!me) {
    return (
      <section class="screen sub-screen" data-testid="screen-profile">
        <header class="topbar">
          <button class="round-btn small" onClick={() => go("/map")} aria-label="返回">
            <IconBack />
          </button>
          <h1>我的檔案</h1>
          <span />
        </header>
        <div class="rw-body">
          <Banner kind="error">交友功能暫時無法使用：{s.error ?? "未知錯誤"}。拍照與圖鑑不受影響。</Banner>
        </div>
      </section>
    );
  }
  const url = inviteUrl(me);
  const person = personById(me.id, s);

  async function commitName() {
    if (name === me!.name) return;
    try {
      await updateMyName(name);
      setNameErr("");
      toast("已更新名字", "ok");
    } catch (e) {
      setNameErr(errText(e));
      setName(me!.name);
    }
  }
  async function onPick(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      await setMyPhoto(await squareAvatar(file));
      toast("已更換頭像", "ok");
    } catch (err) {
      toast(`無法使用這張照片：${(err as Error).message}`, "error");
    }
  }

  return (
    <section class="screen sub-screen profile-screen" data-testid="screen-profile">
      <header class="topbar">
        <button class="round-btn small" onClick={() => (history.length > 1 ? history.back() : go("/map"))} aria-label="返回" data-testid="profile-back">
          <IconBack />
        </button>
        <h1>我的檔案</h1>
        <button class="round-btn small" onClick={() => setShowQr(true)} aria-label="顯示我的 QR Code" data-testid="profile-qr-btn">
          <IconQr />
        </button>
      </header>
      <div class="rw-body">
        <div class="profile-head">
          <button class="profile-avatar" onClick={() => fileRef.current?.click()} aria-label="更換頭像照片" data-testid="profile-avatar">
            <Avatar person={person} size={112} ring />
          </button>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPick} data-testid="profile-photo-input" />
          <div class="profile-photo-actions">
            <button class="btn link" onClick={() => fileRef.current?.click()} data-testid="profile-photo-edit">
              <IconImage width={18} height={18} /> {me.photo ? "更換照片" : "選擇照片"}
            </button>
            {me.photo && (
              <button
                class="btn link muted"
                onClick={async () => {
                  try {
                    await setMyPhoto(null);
                  } catch (e) {
                    toast(errText(e), "error");
                  }
                }}
                data-testid="profile-photo-remove"
              >
                移除照片
              </button>
            )}
          </div>
          <label class="field profile-name">
            <span class="label">名字</span>
            <input
              type="text"
              value={name}
              maxLength={NAME_MAX_SOCIAL}
              onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)}
              onBlur={commitName}
              onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
              aria-invalid={!!nameErr}
              data-testid="profile-name"
            />
            {nameErr && (
              <span class="field-error" data-testid="profile-name-error">
                {nameErr}
              </span>
            )}
          </label>
          <p class="muted-text small" data-testid="profile-handle">
            你的代碼：@{me.handle}
          </p>
          {!me.photo && (
            <div class="swatches avatar-colors" role="radiogroup" aria-label="頭像底色">
              {AVATAR_COLORS.map((c) => (
                <button
                  key={c}
                  role="radio"
                  aria-checked={me.avatar.color === c}
                  aria-label={`頭像底色 ${c}`}
                  class={`swatch ${me.avatar.color === c ? "on" : ""}`}
                  style={{ background: c }}
                  onClick={() => updateMyColor(c).catch((e) => toast(errText(e), "error"))}
                />
              ))}
            </div>
          )}
        </div>

        <div class="card invite-card" data-testid="invite-card">
          <h3>邀請朋友加入 {APP_NAME}</h3>
          <p class="invite-link">
            <span data-testid="invite-link">{url}</span>
          </p>
          <ShareRow me={me} url={url} />
        </div>

        <button class="card row-link" onClick={() => go("/friends")} data-testid="profile-friends">
          <IconUsers />
          <span>朋友</span>
          <b>{s.friends.length}</b>
          <IconChevronRight />
        </button>

        <div class="banner warn small-banner">
          <b>示範版說明：</b>目前沒有伺服器。你的照片只存在這支手機，朋友看不到；邀請連結可以讓朋友把你加進他的朋友列表，但雙方的收藏、留言與塗鴉要等接上後端才會同步。朋友列表裡標「示範」的是虛構朋友。
        </div>
      </div>

      {showQr && (
        <div class="sheet-backdrop" onClick={() => setShowQr(false)} data-testid="qr-sheet">
          <div class="sheet qr-sheet" role="dialog" aria-modal="true" aria-label="我的 QR Code" onClick={(e) => e.stopPropagation()}>
            <div class="sheet-grip" />
            <button class="icon-btn sheet-close" onClick={() => setShowQr(false)} aria-label="關閉" data-testid="qr-close">
              <IconClose />
            </button>
            <div class="qr-card">
              <InviteQr url={url} me={me} />
              <p class="qr-card-text">
                Add me on <b>{APP_NAME}</b>
              </p>
            </div>
            <h3 class="center">分享你的檔案！</h3>
            <ShareRow me={me} url={url} />
          </div>
        </div>
      )}
    </section>
  );
}

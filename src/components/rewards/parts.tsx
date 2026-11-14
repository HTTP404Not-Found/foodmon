import qrcode from "qrcode-generator";
import type { ComponentChildren } from "preact";
import { go } from "../../router";
import { artDataUri, artSvg } from "../../rewards/art";
import type { ArtKind } from "../../rewards/catalog";
import { qrPayload } from "../../rewards/redeem";
import type { VoucherView } from "../../rewards/types";
import { VOUCHER_TEXT } from "../../rewards/redeem";
import { IconBack, IconCoin } from "../icons";

/** 點數餘額小標籤，點了進入點數明細。 */
export function PointsChip({ balance }: { balance: number | null }) {
  return (
    <button class="chip points-chip" onClick={() => go("/points")} data-testid="points-chip" aria-label="點數明細">
      <IconCoin width={18} height={18} />
      <span data-testid="points-balance">{balance ?? "–"}</span>
      <span class="unit">點</span>
    </button>
  );
}

/** 子頁面頂列：返回＋標題。 */
export function SubHeader({ title, back, right }: { title: string; back: string; right?: ComponentChildren }) {
  return (
    <header class="topbar sub-header">
      <button class="round-btn small" onClick={() => go(back, true)} aria-label="返回" data-testid="sub-back">
        <IconBack />
      </button>
      <h1>{title}</h1>
      <div class="sub-right">{right}</div>
    </header>
  );
}

export function RewardArt({ kind, class: cls }: { kind: ArtKind; class?: string }) {
  return <img class={`reward-art ${cls ?? ""}`} src={artDataUri(kind)} alt="" draggable={false} />;
}

export function Progress({ value, max, testid }: { value: number; max: number; testid?: string }) {
  const pct = Math.max(0, Math.min(100, Math.round((value / Math.max(1, max)) * 100)));
  return (
    <div class="progress" role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} data-testid={testid}>
      <div class="progress-bar" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Pill({ tone, children, testid }: { tone: "ok" | "warn" | "muted" | "info" | "danger"; children: ComponentChildren; testid?: string }) {
  return (
    <span class={`pill ${tone}`} data-testid={testid}>
      {children}
    </span>
  );
}

export const VIEW_TONE: Record<VoucherView, "ok" | "warn" | "muted" | "info" | "danger"> = {
  issued: "ok",
  redeemed: "info",
  ready: "warn",
  used: "muted",
  done: "muted",
  expired: "danger",
  refunded: "muted",
};

export function VoucherPill({ view }: { view: VoucherView }) {
  return (
    <Pill tone={VIEW_TONE[view]} testid="voucher-status">
      {VOUCHER_TEXT[view]}
    </Pill>
  );
}

export function DemoBanner({ children }: { children?: ComponentChildren }) {
  return (
    <div class="banner warn demo-banner" role="note" data-testid="demo-banner">
      <strong>示範資料</strong>
      {children ?? "：店家、優惠與商品皆為虛構，沒有任何真實合作，也不可在任何實體店家使用。"}
    </div>
  );
}

export function LoadFail({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <div class="load-fail" data-testid="rewards-error">
      <div class="banner error" role="alert">
        {message}
      </div>
      <p class="muted-text">拍照、去背與圖鑑功能不受影響。</p>
      <button class="btn primary" onClick={onRetry} data-testid="rewards-retry">
        重試
      </button>
    </div>
  );
}

/** 示範 QR：內容是 foodmon-demo:// 自訂協定（沒有任何真實系統會接受），並加上斜向「DEMO」浮水印。 */
export function DemoQr({ code, dim, label }: { code: string; dim?: boolean; label?: string }) {
  const qr = qrcode(0, "M");
  qr.addData(qrPayload(code));
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  const size = n + 8;
  return (
    <div class={`qr-box ${dim ? "dim" : ""}`} data-testid="voucher-qr">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="示範 QR Code（不可實際使用）" shape-rendering="crispEdges">
        <rect width={size} height={size} fill="#fff" />
        <path transform="translate(4 4)" d={d} fill="#2a2622" />
        <g opacity="0.82" fill="#b3382c" font-family="sans-serif" font-weight="700" font-size={size / 7} text-anchor="middle">
          <text transform={`translate(${size / 2} ${size * 0.34}) rotate(-28)`}>DEMO 示範</text>
          <text transform={`translate(${size / 2} ${size * 0.68}) rotate(-28)`}>不可使用</text>
        </g>
        <rect x="0.4" y="0.4" width={size - 0.8} height={size - 0.8} fill="none" stroke="#b3382c" stroke-width="0.8" stroke-dasharray="2 1.4" />
      </svg>
      {label && <div class="qr-label">{label}</div>}
    </div>
  );
}

export { artSvg };

export function ago(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 60) return "剛剛";
  if (s < 3600) return `${Math.floor(s / 60)} 分鐘前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小時前`;
  return `${Math.floor(s / 86400)} 天前`;
}

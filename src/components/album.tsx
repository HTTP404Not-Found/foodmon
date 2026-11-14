import type { ComponentChildren } from "preact";
import { STAR_COUNT, TASTE, starsOf, type Taste } from "../types";

/**
 * 圖鑑相簿用的小元件（原創繪製：類別小圖示、星星）。
 * 色彩與形狀都由本專案自己的 CSS／SVG 產生，沒有使用任何外部素材。
 */

const G = (children: ComponentChildren) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {children}
  </svg>
);

/** 每個類別一個極簡小圖示（顏色用 currentColor，放在彩色絲帶上為白色） */
export function CategoryGlyph({ cat }: { cat: string }) {
  switch (cat) {
    case "staple": // 碗
      return G(
        <>
          <path d="M3.5 12h17a8.5 8 0 0 1-17 0Z" />
          <path d="M8 8c0-1.6 1-2 1-3.5M12 8c0-1.6 1-2 1-3.5M16 8c0-1.6 1-2 1-3.5" />
        </>,
      );
    case "snack": // 串
      return G(
        <>
          <path d="M4.5 19.5 19.5 4.5" />
          <circle cx="8.5" cy="15.5" r="2.4" />
          <circle cx="12" cy="12" r="2.4" />
          <circle cx="15.5" cy="8.5" r="2.4" />
        </>,
      );
    case "dessert": // 杯子蛋糕
      return G(
        <>
          <path d="M6.5 12.5 8 20h8l1.5-7.5" />
          <path d="M5 12.5a7 5.5 0 0 1 14 0Z" />
          <circle cx="12" cy="4.6" r="1.1" />
        </>,
      );
    case "drink": // 杯＋吸管
      return G(
        <>
          <path d="M6 8h12l-1.5 12h-9L6 8Z" />
          <path d="M13 8l2-5h3" />
        </>,
      );
    case "fruit": // 蘋果
      return G(
        <>
          <path d="M12 8.2c-3-2-7-.2-7 4.8 0 4 3 7.2 5 7.2 1 0 1.5-.5 2-.5s1 .5 2 .5c2 0 5-3.2 5-7.2 0-5-4-6.8-7-4.8Z" />
          <path d="M12 8.2c0-2 1-3.6 3-4.2" />
        </>,
      );
    case "veggie": // 葉子
      return G(
        <>
          <path d="M5 19C5 9.5 11 5 20 5c0 9-4 15-13 15" />
          <path d="M5 19 14 10" />
        </>,
      );
    case "meat": // 魚
      return G(
        <>
          <path d="M3 12c3-5 9-6 13-2l5-3v10l-5-3c-4 4-10 3-13-2Z" />
          <circle cx="8" cy="11" r=".9" fill="currentColor" stroke="none" />
        </>,
      );
    case "other": // 閃光
      return G(<path d="m12 3 2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6Z" />);
    default: // 還不確定
      return G(
        <>
          <path d="M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4" />
          <circle cx="12" cy="18" r=".7" fill="currentColor" stroke="none" />
        </>,
      );
  }
}

const STAR_PATH = "M12 2.8l2.75 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17l-5.65 3.1 1.2-6.3-4.6-4.4 6.3-.8L12 2.8Z";

/** 4 格星星；亮幾顆由 starsOf(taste) 決定，未評價＝全灰 */
export function Stars({ taste }: { taste: Taste | undefined }) {
  const n = starsOf(taste);
  const label = taste ? `${TASTE[taste].label}（${n} 星）` : "尚未評價";
  return (
    <span class="stars" role="img" aria-label={label} data-testid="wall-stars" data-stars={n}>
      {Array.from({ length: STAR_COUNT }, (_, i) => (
        <svg key={i} class={`star ${i < n ? "on" : ""}`} viewBox="0 0 24 24" aria-hidden="true">
          <path d={STAR_PATH} />
        </svg>
      ))}
    </span>
  );
}

/**
 * 「好不好吃」選項（新增流程與詳情頁共用，兩邊外觀與規則一致）。
 * 再點一次已選的選項＝取消評價。testidPrefix 例如 "taste" → taste-good / taste-bad。
 */
export function TasteChips({
  value,
  onChange,
  testidPrefix = "taste",
}: {
  value: Taste | null | undefined;
  onChange(next: Taste | null): void;
  testidPrefix?: string;
}) {
  return (
    <div class="chips" role="group" aria-label="好不好吃">
      {(["good", "bad"] as const).map((t) => (
        <button
          key={t}
          type="button"
          class={`chip-btn ${value === t ? "on" : ""}`}
          aria-pressed={value === t}
          onClick={() => onChange(value === t ? null : t)}
          data-testid={`${testidPrefix}-${t}`}
        >
          {TASTE[t].label}（{"★".repeat(TASTE[t].stars)}）
        </button>
      ))}
    </div>
  );
}

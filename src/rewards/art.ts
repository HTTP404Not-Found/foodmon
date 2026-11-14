import type { ArtKind } from "./catalog";

/**
 * 佔位圖（全部是本專案自繪的簡單圖形，沒有任何真實品牌或角色）。
 * 吉祥物「小食精靈」是原創的圓點臉小團子，只是示範用的佔位設計。
 */

const BG: Record<ArtKind, string> = {
  dumpling: "#fce4bf",
  drink: "#d6ecf3",
  dessert: "#f9d9d0",
  bowl: "#dcefd6",
  ticket: "#fff0c9",
  keychain: "#d6ecf3",
  sticker: "#fce4bf",
};

function shapes(kind: ArtKind): string {
  switch (kind) {
    case "dumpling":
      return `<path d="M30 62 Q60 20 90 62 Z" fill="#fff6ec" stroke="#cc7a64" stroke-width="3" stroke-linejoin="round"/><path d="M42 58 q4 -10 8 0 M56 52 q4 -12 8 0 M70 58 q4 -10 8 0" fill="none" stroke="#cc7a64" stroke-width="2.5" stroke-linecap="round"/><ellipse cx="60" cy="66" rx="34" ry="5" fill="#1a6079" opacity=".25"/>`;
    case "drink":
      return `<path d="M42 28 h36 l-5 44 q-1 6 -7 6 h-12 q-6 0 -7 -6 Z" fill="#fff6ec" stroke="#1a6079" stroke-width="3" stroke-linejoin="round"/><path d="M45 44 h30 l-2 24 h-26 Z" fill="#cc7a64" opacity=".75"/><path d="M62 28 L70 10" stroke="#1a6079" stroke-width="4" stroke-linecap="round"/>`;
    case "dessert":
      return `<path d="M36 66 h48 l-6 -26 h-36 Z" fill="#fff6ec" stroke="#cc7a64" stroke-width="3" stroke-linejoin="round"/><circle cx="60" cy="34" r="9" fill="#cc7a64"/><path d="M60 25 q3 -8 8 -9" stroke="#1a6079" stroke-width="3" fill="none" stroke-linecap="round"/><rect x="32" y="66" width="56" height="6" rx="3" fill="#1a6079" opacity=".3"/>`;
    case "bowl":
      return `<path d="M28 44 h64 q0 28 -32 28 q-32 0 -32 -28 Z" fill="#fff6ec" stroke="#1a6079" stroke-width="3" stroke-linejoin="round"/><path d="M42 44 q4 -10 8 0 M58 44 q4 -14 8 0 M72 44 q4 -9 8 0" stroke="#5a9a52" stroke-width="3" fill="none" stroke-linecap="round"/>`;
    case "ticket":
      return `<path d="M24 30 h72 v14 a7 7 0 0 0 0 14 v14 h-72 v-14 a7 7 0 0 0 0 -14 Z" fill="#fff6ec" stroke="#cc7a64" stroke-width="3" stroke-linejoin="round"/><path d="M72 32 v40" stroke="#cc7a64" stroke-width="2.5" stroke-dasharray="4 4"/><path d="M38 46 h22 M38 58 h16" stroke="#1a6079" stroke-width="3.5" stroke-linecap="round"/>`;
    case "keychain":
      return `<circle cx="60" cy="16" r="9" fill="none" stroke="#1a6079" stroke-width="3.5"/><path d="M60 25 v8" stroke="#1a6079" stroke-width="3.5"/><ellipse cx="60" cy="56" rx="26" ry="23" fill="#fff6ec" stroke="#1a6079" stroke-width="3"/><circle cx="51" cy="52" r="3" fill="#2a2622"/><circle cx="69" cy="52" r="3" fill="#2a2622"/><path d="M54 62 q6 6 12 0" stroke="#2a2622" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M60 34 q8 -10 14 -4 q-6 6 -14 4 Z" fill="#5a9a52"/>`;
    case "sticker":
      return `<rect x="30" y="18" width="46" height="46" rx="9" fill="#fff6ec" stroke="#1a6079" stroke-width="3" transform="rotate(-8 53 41)"/><rect x="48" y="30" width="44" height="44" rx="9" fill="#f9d9d0" stroke="#cc7a64" stroke-width="3" transform="rotate(6 70 52)"/><path d="M70 42 l3.5 8 8.5 .8 -6.5 5.6 2 8.4 -7.5 -4.5 -7.5 4.5 2 -8.4 -6.5 -5.6 8.5 -.8 Z" fill="#cc7a64"/>`;
  }
}

export function artSvg(kind: ArtKind, label = "示範"): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 90"><rect width="120" height="90" rx="10" fill="${BG[kind]}"/>${shapes(kind)}<rect x="6" y="6" width="30" height="15" rx="7.5" fill="#1a6079"/><text x="21" y="17" font-size="9" font-family="sans-serif" fill="#fff" text-anchor="middle">${label}</text></svg>`;
}

export function artDataUri(kind: ArtKind, label?: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(artSvg(kind, label))}`;
}

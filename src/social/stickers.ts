/**
 * 內建貼圖：全部是本專案原創繪製的 SVG（沒有使用任何外部素材或角色）。
 * 每張都是 100×100 的 viewBox，自帶白色外框，貼在任何底色上都看得清楚。
 */

export interface BuiltinSticker {
  key: string;
  label: string;
  svg: string;
}

const W = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`;
const OUT = 'stroke="#fff" stroke-width="9" stroke-linejoin="round" stroke-linecap="round" paint-order="stroke"';
const FONT = "font-family=\"'Arial Rounded MT Bold','PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif\" font-weight=\"900\"";

export const BUILTIN_STICKERS: BuiltinSticker[] = [
  {
    key: "heart",
    label: "愛心",
    svg: W(`<path d="M50 86C22 66 10 52 10 35c0-12 9-21 20-21 9 0 15 5 20 13 5-8 11-13 20-13 11 0 20 9 20 21 0 17-12 31-40 51Z" fill="#e5484d" ${OUT}/><path d="M50 86C22 66 10 52 10 35c0-12 9-21 20-21 9 0 15 5 20 13 5-8 11-13 20-13 11 0 20 9 20 21 0 17-12 31-40 51Z" fill="none" stroke="#9f1d22" stroke-width="3"/><ellipse cx="29" cy="32" rx="7" ry="5" fill="#fff" opacity=".7" transform="rotate(-30 29 32)"/>`),
  },
  {
    key: "star",
    label: "星星",
    svg: W(`<path d="M50 8l11 25 27 3-20 18 6 27-24-14-24 14 6-27-20-18 27-3Z" fill="#f7c331" ${OUT}/><path d="M50 8l11 25 27 3-20 18 6 27-24-14-24 14 6-27-20-18 27-3Z" fill="none" stroke="#a86b00" stroke-width="3" stroke-linejoin="round"/><circle cx="41" cy="45" r="3.5" fill="#5a3b00"/><circle cx="59" cy="45" r="3.5" fill="#5a3b00"/><path d="M43 55q7 6 14 0" fill="none" stroke="#5a3b00" stroke-width="3" stroke-linecap="round"/>`),
  },
  {
    key: "sparkle",
    label: "閃亮",
    svg: W(`<g ${OUT}><path d="M38 12c3 18 8 23 26 26-18 3-23 8-26 26-3-18-8-23-26-26 18-3 23-8 26-26Z" fill="#ffd84a"/><path d="M74 52c2 11 5 14 16 16-11 2-14 5-16 16-2-11-5-14-16-16 11-2 14-5 16-16Z" fill="#7dd3fc"/><path d="M26 70c1.5 7 3.5 9 10 10-6.5 1-8.5 3-10 10-1.5-7-3.5-9-10-10 6.5-1 8.5-3 10-10Z" fill="#f9a8d4"/></g>`),
  },
  {
    key: "yum",
    label: "YUM!",
    svg: W(`<path d="M14 22h72a8 8 0 0 1 8 8v32a8 8 0 0 1-8 8H44l-16 14 3-14H14a8 8 0 0 1-8-8V30a8 8 0 0 1 8-8Z" fill="#ff8a3d" ${OUT}/><text x="50" y="56" text-anchor="middle" font-size="27" fill="#fff" ${FONT} stroke="#b4500e" stroke-width="2" paint-order="stroke">YUM!</text>`),
  },
  {
    key: "haochi",
    label: "好吃！",
    svg: W(`<ellipse cx="50" cy="48" rx="42" ry="30" fill="#fff6c2" ${OUT}/><ellipse cx="50" cy="48" rx="42" ry="30" fill="none" stroke="#2a2622" stroke-width="3"/><path d="M30 74l-6 14 18-10" fill="#fff6c2" stroke="#2a2622" stroke-width="3" stroke-linejoin="round"/><text x="50" y="58" text-anchor="middle" font-size="28" fill="#d6453d" ${FONT}>好吃！</text>`),
  },
  {
    key: "bichi",
    label: "必吃印章",
    svg: W(`<circle cx="50" cy="50" r="40" fill="#fff" ${OUT}/><circle cx="50" cy="50" r="38" fill="none" stroke="#c9302c" stroke-width="5"/><circle cx="50" cy="50" r="31" fill="none" stroke="#c9302c" stroke-width="2"/><text x="50" y="62" text-anchor="middle" font-size="32" fill="#c9302c" ${FONT} transform="rotate(-12 50 50)">必吃</text>`),
  },
  {
    key: "tui",
    label: "推！",
    svg: W(`<path d="M50 6l9 16 18-6-4 18 18 6-15 11 11 15-19 1 1 19-17-9-12 15-6-18-18 4 7-17-16-10 17-7-5-18 18 5Z" fill="#22b8cf" ${OUT}/><text x="51" y="61" text-anchor="middle" font-size="30" fill="#fff" ${FONT} stroke="#0b6e7c" stroke-width="2" paint-order="stroke">推！</text>`),
  },
  {
    key: "spicy",
    label: "辣",
    svg: W(`<path d="M52 90c-20 0-32-14-30-32 2-14 12-20 14-36 10 8 12 18 10 26 6-6 8-14 6-24 14 10 24 24 24 38 0 16-10 28-24 28Z" fill="#ff5a36" ${OUT}/><path d="M52 90c-10 0-16-8-15-17 1-7 7-11 8-19 8 6 10 12 9 18 4-3 5-7 4-12 7 6 10 12 10 18 0 7-6 12-16 12Z" fill="#ffc53d"/><path d="M52 90c-20 0-32-14-30-32 2-14 12-20 14-36 10 8 12 18 10 26 6-6 8-14 6-24 14 10 24 24 24 38 0 16-10 28-24 28Z" fill="none" stroke="#a3240f" stroke-width="3" stroke-linejoin="round"/>`),
  },
  {
    key: "crown",
    label: "皇冠",
    svg: W(`<path d="M14 74l-4-46 22 18 18-28 18 28 22-18-4 46Z" fill="#ffcf33" ${OUT}/><path d="M14 74l-4-46 22 18 18-28 18 28 22-18-4 46Z" fill="none" stroke="#9a6a00" stroke-width="3" stroke-linejoin="round"/><rect x="13" y="72" width="74" height="12" rx="4" fill="#f2a900" stroke="#9a6a00" stroke-width="3"/><circle cx="50" cy="56" r="6" fill="#e5484d"/><circle cx="30" cy="60" r="4" fill="#4dabf7"/><circle cx="70" cy="60" r="4" fill="#4dabf7"/>`),
  },
  {
    key: "drool",
    label: "流口水",
    svg: W(`<circle cx="50" cy="50" r="40" fill="#ffd43b" ${OUT}/><circle cx="50" cy="50" r="40" fill="none" stroke="#a87900" stroke-width="3"/><path d="M28 42q7-8 14 0M58 42q7-8 14 0" fill="none" stroke="#5a3b00" stroke-width="4" stroke-linecap="round"/><path d="M32 58q18 18 36 0" fill="#9b2c2c" stroke="#5a3b00" stroke-width="3.5" stroke-linejoin="round"/><path d="M48 66q8 1 10-6 6 8-2 14-8 3-8-8Z" fill="#ff8fa3"/><path d="M68 60q4 10 0 16-4-6 0-16Z" fill="#74c0fc"/><circle cx="26" cy="54" r="5" fill="#ff8787" opacity=".6"/><circle cx="74" cy="54" r="5" fill="#ff8787" opacity=".6"/>`),
  },
  {
    key: "chopsticks",
    label: "筷子",
    svg: W(`<g ${OUT}><path d="M22 86 70 10" stroke="#8b5a2b" stroke-width="9"/><path d="M34 90 86 22" stroke="#a9713a" stroke-width="9"/></g><path d="M22 86 70 10" stroke="#8b5a2b" stroke-width="7" stroke-linecap="round"/><path d="M34 90 86 22" stroke="#a9713a" stroke-width="7" stroke-linecap="round"/><path d="M60 26 70 10M76 35 86 22" stroke="#e5484d" stroke-width="7" stroke-linecap="round"/>`),
  },
  {
    key: "arrow",
    label: "箭頭",
    svg: W(`<path d="M14 70C20 40 46 26 70 34" fill="none" stroke="#fff" stroke-width="15" stroke-linecap="round"/><path d="M14 70C20 40 46 26 70 34" fill="none" stroke="#2a2622" stroke-width="6" stroke-linecap="round"/><path d="M58 20 84 38 56 50" fill="none" stroke="#fff" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/><path d="M58 20 84 38 56 50" fill="none" stroke="#2a2622" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`),
  },
  {
    key: "tape",
    label: "紙膠帶",
    svg: W(`<g transform="rotate(-18 50 50)"><path d="M4 38h92l-3 6 3 6-3 6 3 6H4l3-6-3-6 3-6Z" fill="#9ad3c3" opacity=".85" stroke="#fff" stroke-width="2"/><path d="M14 42h8M30 42h8M46 42h8M62 42h8M78 42h8M14 58h8M30 58h8M46 58h8M62 58h8M78 58h8" stroke="#fff" stroke-width="3" opacity=".8"/></g>`),
  },
  {
    key: "tape-pink",
    label: "粉紅膠帶",
    svg: W(`<g transform="rotate(14 50 50)"><path d="M4 38h92l-3 6 3 6-3 6 3 6H4l3-6-3-6 3-6Z" fill="#f7b2c4" opacity=".85" stroke="#fff" stroke-width="2"/><circle cx="20" cy="50" r="3.5" fill="#fff"/><circle cx="40" cy="50" r="3.5" fill="#fff"/><circle cx="60" cy="50" r="3.5" fill="#fff"/><circle cx="80" cy="50" r="3.5" fill="#fff"/></g>`),
  },
  {
    key: "flower",
    label: "小花",
    svg: W(`<g ${OUT}>${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="50" cy="27" rx="14" ry="19" fill="#ff9ec4" transform="rotate(${a} 50 50)"/>`).join("")}</g>${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="50" cy="27" rx="14" ry="19" fill="#ff9ec4" stroke="#c2255c" stroke-width="2.5" transform="rotate(${a} 50 50)"/>`).join("")}<circle cx="50" cy="50" r="12" fill="#ffd43b" stroke="#c28f00" stroke-width="2.5"/>`),
  },
  {
    key: "rainbow",
    label: "彩虹",
    svg: W(`<path d="M8 74a42 42 0 0 1 84 0" fill="none" stroke="#fff" stroke-width="40"/><path d="M14 74a36 36 0 0 1 72 0" fill="none" stroke="#ff6b6b" stroke-width="8"/><path d="M22 74a28 28 0 0 1 56 0" fill="none" stroke="#ffd43b" stroke-width="8"/><path d="M30 74a20 20 0 0 1 40 0" fill="none" stroke="#69db7c" stroke-width="8"/><path d="M38 74a12 12 0 0 1 24 0" fill="none" stroke="#4dabf7" stroke-width="8"/><ellipse cx="18" cy="78" rx="14" ry="9" fill="#fff" stroke="#c5ced6" stroke-width="2"/><ellipse cx="82" cy="78" rx="14" ry="9" fill="#fff" stroke="#c5ced6" stroke-width="2"/>`),
  },
];

export const BUILTIN_KEYS: ReadonlySet<string> = new Set(BUILTIN_STICKERS.map((s) => s.key));

export const svgDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

const urlCache = new Map<string, string>();
export function builtinStickerUrl(key: string): string | null {
  const hit = urlCache.get(key);
  if (hit) return hit;
  const s = BUILTIN_STICKERS.find((x) => x.key === key);
  if (!s) return null;
  const url = svgDataUrl(s.svg);
  urlCache.set(key, url);
  return url;
}

/**
 * 示範朋友收藏用的美食插圖：全部是本專案原創繪製的簡單 SVG（透明背景，像去背後的貼紙）。
 * 只用在「示範朋友」的假資料上，不是任何人真的拍的照片。
 */

const S = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">${body}</svg>`;
const INK = 'stroke="#3b2a1e" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"';

export const DEMO_ART: Record<string, string> = {
  bubbletea: S(
    `<path d="M58 62h84l-10 118a10 10 0 0 1-10 9H78a10 10 0 0 1-10-9Z" fill="#e8c9a0" ${INK}/><path d="M61 96h78" stroke="#fff" stroke-width="6" opacity=".6"/>` +
      Array.from({ length: 11 }, (_, i) => `<circle cx="${80 + (i % 4) * 13 + (i > 7 ? 6 : 0)}" cy="${170 - Math.floor(i / 4) * 12}" r="6.5" fill="#3b2a1e"/>`).join("") +
      `<rect x="50" y="50" width="100" height="16" rx="6" fill="#fff" ${INK}/><path d="M108 66 124 8" stroke="#e5484d" stroke-width="10" stroke-linecap="round"/><path d="M108 66 124 8" stroke="#3b2a1e" stroke-width="2" stroke-linecap="round" opacity=".4"/>`,
  ),
  xiaolongbao: S(
    `<ellipse cx="100" cy="150" rx="84" ry="30" fill="#c58a4a" ${INK}/><path d="M16 150v14c0 17 38 30 84 30s84-13 84-30v-14" fill="#a8703a" ${INK}/>` +
      [
        [62, 128],
        [138, 128],
        [100, 112],
      ]
        .map(
          ([x, y]) =>
            `<path d="M${x - 34} ${y + 10}c0-30 16-44 34-50 18 6 34 20 34 50 0 8-15 12-34 12s-34-4-34-12Z" fill="#fbf3e6" ${INK}/><path d="M${x} ${y - 40}c-4 10-12 18-20 24M${x} ${y - 40}c4 10 12 18 20 24M${x} ${y - 40}v26" stroke="#d9c7ab" stroke-width="3" fill="none" stroke-linecap="round"/>`,
        )
        .join(""),
  ),
  chicken: S(
    `<path d="M40 70h120l-14 120H54Z" fill="#f4ead8" ${INK}/><path d="M40 70h120" ${INK}/><path d="M60 100h80M58 120h84" stroke="#e5484d" stroke-width="5" opacity=".55"/>` +
      [
        [70, 66],
        [100, 52],
        [130, 64],
        [86, 40],
        [118, 36],
      ]
        .map(([x, y]) => `<path d="M${x - 18} ${y}q-2-16 14-18q16-2 20 12q4 14-10 20q-22 6-24-14Z" fill="#c9792b" ${INK}/><circle cx="${x - 4}" cy="${y - 4}" r="2.5" fill="#8a4a12"/><circle cx="${x + 5}" cy="${y + 3}" r="2" fill="#8a4a12"/>`)
        .join("") +
      `<path d="M150 26l6 14M160 22l-2 12" stroke="#3f9b5a" stroke-width="5" stroke-linecap="round"/>`,
  ),
  mangoice: S(
    `<path d="M30 112h140l-18 64a12 12 0 0 1-12 9H60a12 12 0 0 1-12-9Z" fill="#cfe8f3" ${INK}/><path d="M24 112c0-48 34-78 76-78s76 30 76 78Z" fill="#fff" ${INK}/>` +
      [
        [60, 86],
        [96, 68],
        [132, 84],
        [80, 102],
        [118, 104],
        [104, 46],
      ]
        .map(([x, y]) => `<rect x="${x - 13}" y="${y - 13}" width="26" height="26" rx="6" fill="#ffb627" stroke="#c77700" stroke-width="3" transform="rotate(${(x * 7) % 40 - 20} ${x} ${y})"/>`)
        .join("") +
      `<path d="M40 100q30 14 60 2t60 0" fill="none" stroke="#ffd166" stroke-width="7" stroke-linecap="round" opacity=".8"/>`,
  ),
  pizza: S(
    `<path d="M100 186 22 40q78-36 156 0Z" fill="#ffd27a" ${INK}/><path d="M22 40q78-36 156 0l-8 16q-70-30-140 0Z" fill="#d18b3b" ${INK}/>` +
      [
        [80, 76],
        [124, 78],
        [100, 116],
        [70, 112],
        [104, 152],
      ]
        .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="12" fill="#d6453d" stroke="#8f2a24" stroke-width="3"/><circle cx="${x - 3}" cy="${y - 3}" r="2.5" fill="#ff9b8f"/>`)
        .join("") +
      `<path d="M92 92l8 6M132 108l6-6M62 90l-6 6" stroke="#3f9b5a" stroke-width="5" stroke-linecap="round"/>`,
  ),
  nigiri: S(
    `<rect x="34" y="104" width="132" height="62" rx="30" fill="#fbfbf6" ${INK}/><path d="M28 104c10-28 40-40 72-40s62 12 72 40c-4 14-30 18-72 18s-68-4-72-18Z" fill="#ff8a5c" ${INK}/><path d="M56 82c10 18 14 28 12 38M86 72c10 18 12 30 10 46M118 72c8 18 10 30 8 46M146 82c6 14 6 24 4 36" stroke="#fff" stroke-width="6" stroke-linecap="round" fill="none" opacity=".75"/><rect x="88" y="98" width="24" height="70" fill="#22313a" ${INK}/>`,
  ),
  beefnoodle: S(
    `<path d="M18 92h164c0 50-36 88-82 88S18 142 18 92Z" fill="#f2f2ee" ${INK}/><path d="M30 120h140" stroke="#1a6079" stroke-width="6"/><ellipse cx="100" cy="92" rx="82" ry="20" fill="#b5541c" ${INK}/><path d="M42 92q20-14 40 0t40 0 40 0" fill="none" stroke="#f6d27a" stroke-width="7" stroke-linecap="round"/><rect x="58" y="74" width="30" height="20" rx="6" fill="#7a3b1a" ${INK}/><rect x="106" y="76" width="32" height="18" rx="6" fill="#7a3b1a" ${INK}/><circle cx="90" cy="96" r="5" fill="#69db7c"/><circle cx="130" cy="98" r="4" fill="#69db7c"/><circle cx="72" cy="100" r="4" fill="#69db7c"/><path d="M118 20 92 84M136 24 100 86" stroke="#c8a165" stroke-width="7" stroke-linecap="round"/>`,
  ),
  daifuku: S(
    `<ellipse cx="100" cy="132" rx="70" ry="52" fill="#fff4f6" ${INK}/><path d="M74 94q26-60 52 0" fill="#e5484d" ${INK}/><path d="M86 62q14-14 28 0-6 8-14 6-8 2-14-6Z" fill="#3f9b5a" ${INK}/><circle cx="92" cy="80" r="2.5" fill="#ffd6d6"/><circle cx="106" cy="86" r="2.5" fill="#ffd6d6"/><circle cx="72" cy="140" r="5" fill="#3b2a1e"/><circle cx="128" cy="140" r="5" fill="#3b2a1e"/><path d="M92 150q8 8 16 0" fill="none" stroke="#3b2a1e" stroke-width="4" stroke-linecap="round"/><circle cx="60" cy="152" r="8" fill="#ffb3c1" opacity=".7"/><circle cx="140" cy="152" r="8" fill="#ffb3c1" opacity=".7"/>`,
  ),
  donut: S(
    `<circle cx="100" cy="104" r="80" fill="#d9a066" ${INK}/><path d="M28 96c4-40 36-64 72-64s68 24 72 64c-6 16-14 14-20 22-8 10-18 4-26 12-10 8-18-4-28 2-10 6-18-6-28-2-10 4-18-8-26-14-8-6-14-8-16-20Z" fill="#ff8fb8" ${INK}/><circle cx="100" cy="104" r="24" fill="none" ${INK}/><circle cx="100" cy="104" r="22" fill="#fff" opacity="0"/>` +
      [
        [66, 70, "#4dabf7"],
        [96, 56, "#ffd43b"],
        [130, 66, "#69db7c"],
        [146, 96, "#fff"],
        [58, 102, "#ffd43b"],
        [118, 78, "#fff"],
        [80, 88, "#e5484d"],
      ]
        .map(([x, y, c]) => `<rect x="${x}" y="${y}" width="12" height="4.5" rx="2" fill="${c}" transform="rotate(${(Number(x) * 13) % 90} ${x} ${y})"/>`)
        .join(""),
  ),
  watermelon: S(
    `<path d="M14 70h172a86 86 0 0 1-172 0Z" fill="#3f9b5a" ${INK}/><path d="M26 70h148a74 74 0 0 1-148 0Z" fill="#f2f7e8"/><path d="M34 70h132a66 66 0 0 1-132 0Z" fill="#ff5d6c"/>` +
      [
        [70, 92],
        [100, 104],
        [130, 92],
        [84, 120],
        [116, 120],
        [100, 84],
      ]
        .map(([x, y]) => `<path d="M${x} ${y}q4 6 0 10-4-4 0-10Z" fill="#2a2622"/>`)
        .join("") +
      `<path d="M14 70h172" ${INK}/>`,
  ),
  corn: S(
    `<g transform="rotate(-30 100 100)"><path d="M70 30q30-20 60 0v130q-30 20-60 0Z" fill="#f2b01e" ${INK}/>` +
      Array.from({ length: 6 }, (_, r) => Array.from({ length: 3 }, (_, c) => `<rect x="${78 + c * 15}" y="${40 + r * 19}" width="12" height="15" rx="5" fill="${(r + c) % 3 === 0 ? "#b5541c" : "#ffd166"}" opacity=".95"/>`).join("")).join("") +
      `<path d="M70 150q-20 20-10 40 20-10 30-30M130 150q20 20 10 40-20-10-30-30" fill="#5fa84f" ${INK}/><path d="M96 160v34" stroke="#8a5a2b" stroke-width="8" stroke-linecap="round"/></g>`,
  ),
  douhua: S(
    `<path d="M22 96h156c0 46-34 80-78 80S22 142 22 96Z" fill="#c9e4de" ${INK}/><ellipse cx="100" cy="96" rx="78" ry="18" fill="#e9b872" ${INK}/><path d="M54 92q46 20 92 0q-10-18-46-18t-46 18Z" fill="#fffaf0" ${INK}/>` +
      [
        [62, 100, "#7a3b1a"],
        [80, 106, "#7a3b1a"],
        [124, 104, "#7a3b1a"],
        [140, 98, "#7a3b1a"],
        [104, 108, "#3b2a1e"],
      ]
        .map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="6" fill="${c}"/>`)
        .join("") +
      `<path d="M130 40q20 10 10 46" fill="none" stroke="#a9713a" stroke-width="8" stroke-linecap="round"/><ellipse cx="140" cy="86" rx="12" ry="7" fill="#a9713a" transform="rotate(-20 140 86)"/>`,
  ),
};

import type { SVGAttributes } from "preact";

type P = SVGAttributes<SVGSVGElement>;
const base: P = {
  width: 24,
  height: 24,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  "stroke-width": 2,
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
  "aria-hidden": true,
};

export const IconMap = (p: P) => (
  <svg {...base} {...p}>
    <path d="M9 4 3 6.5v13L9 17l6 3 6-2.5v-13L15 7 9 4Z" />
    <path d="M9 4v13M15 7v13" />
  </svg>
);
export const IconGrid = (p: P) => (
  <svg {...base} {...p}>
    <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
  </svg>
);
export const IconCamera = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 8h3l1.6-2.4h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
    <circle cx="12" cy="13" r="3.6" />
  </svg>
);
export const IconPlus = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const IconClose = (p: P) => (
  <svg {...base} {...p}>
    <path d="m6 6 12 12M18 6 6 18" />
  </svg>
);
export const IconBack = (p: P) => (
  <svg {...base} {...p}>
    <path d="m15 5-7 7 7 7" />
  </svg>
);
export const IconCheck = (p: P) => (
  <svg {...base} {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);
export const IconLocate = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
    <circle cx="12" cy="12" r="7.5" />
  </svg>
);
export const IconImage = (p: P) => (
  <svg {...base} {...p}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="m4 17 5-4.5 3.5 3L16 12l4 4" />
  </svg>
);
export const IconRefresh = (p: P) => (
  <svg {...base} {...p}>
    <path d="M20 11a8 8 0 0 0-14-4.5L4 9" />
    <path d="M4 4v5h5" />
    <path d="M4 13a8 8 0 0 0 14 4.5L20 15" />
    <path d="M20 20v-5h-5" />
  </svg>
);
export const IconTrash = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 7h16M10 7V4.5h4V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5" />
  </svg>
);
export const IconPin = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" />
    <circle cx="12" cy="9.5" r="2.6" />
  </svg>
);
export const IconEdit = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
    <path d="m13.5 6.5 4 4" />
  </svg>
);
export const IconFork = (p: P) => (
  <svg {...base} {...p}>
    <path d="M7 3v8a2 2 0 0 0 2 2v8M5 3v5a2 2 0 0 0 2 2M9 3v5a2 2 0 0 1-2 2" />
    <path d="M17 3c-2 2-3 4.5-3 7.5 0 1.4.9 2.5 3 2.5V21" />
  </svg>
);

export const IconTask = (p: P) => (
  <svg {...base} {...p}>
    <rect x="4" y="3.5" width="16" height="17" rx="3" />
    <path d="m8.5 9 1.6 1.6L13 7.8M8.5 15.5h7" />
  </svg>
);
export const IconGift = (p: P) => (
  <svg {...base} {...p}>
    <rect x="3.5" y="9" width="17" height="11" rx="2" />
    <path d="M3.5 13h17M12 9v11" />
    <path d="M12 9C9.5 8 8 6.5 8.8 5.2 10 3.6 12 5.8 12 9Zm0 0c2.5-1 4-2.5 3.2-3.8C14 3.6 12 5.8 12 9Z" />
  </svg>
);
export const IconTrophy = (p: P) => (
  <svg {...base} {...p}>
    <path d="M8 4h8v5a4 4 0 0 1-8 0V4Z" />
    <path d="M8 6H4.5c0 3 1.5 4.5 3.6 4.8M16 6h3.5c0 3-1.5 4.5-3.6 4.8M12 13v4M8.5 20h7M10 17h4" />
  </svg>
);
export const IconLock = (p: P) => (
  <svg {...base} {...p}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);
export const IconCoin = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5v9M9.5 10c0-1.2 1.1-2 2.5-2s2.5.8 2.5 2-1.1 1.8-2.5 2-2.5.8-2.5 2 1.1 2 2.5 2 2.5-.8 2.5-2" />
  </svg>
);

/* ---------- 交友、留言、塗鴉 ---------- */
export const IconUsers = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="9" cy="8.5" r="3.5" />
    <path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" />
    <path d="M15.5 5.2a3.4 3.4 0 0 1 0 6.6M17.5 14.8c2.2.6 3.6 2.3 4 5.2" />
  </svg>
);
export const IconUserPlus = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="10" cy="8.5" r="3.5" />
    <path d="M3.5 20c.6-3.6 3.2-5.5 6.5-5.5 1.6 0 3 .4 4.1 1.2M18.5 13v6M15.5 16h6" />
  </svg>
);
export const IconChevronDown = (p: P) => (
  <svg {...base} {...p}>
    <path d="m6 9 6 6 6-6" />
  </svg>
);
export const IconChevronRight = (p: P) => (
  <svg {...base} {...p}>
    <path d="m9 6 6 6-6 6" />
  </svg>
);
export const IconChat = (p: P) => (
  <svg {...base} {...p}>
    <path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" />
  </svg>
);
export const IconSend = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 12 20 4l-5 16-3.5-6.5L4 12Z" />
    <path d="m11.5 13.5 4-4" />
  </svg>
);
export const IconPen = (p: P) => (
  <svg {...base} {...p}>
    <path d="M15 4.5 19.5 9 9 19.5 3.5 20.5 4.5 15 15 4.5Z" />
    <path d="m13 6.5 4.5 4.5" />
  </svg>
);
export const IconMarker = (p: P) => (
  <svg {...base} {...p}>
    <path d="m14 4 6 6-8 8H7v-5l7-9Z" />
    <path d="M4 21h9" />
  </svg>
);
export const IconEraser = (p: P) => (
  <svg {...base} {...p}>
    <path d="M8.5 20H20M4.6 14.6l8-8a2 2 0 0 1 2.8 0l3.5 3.5a2 2 0 0 1 0 2.8L12.4 19.4a2 2 0 0 1-1.4.6H8.6a2 2 0 0 1-1.4-.6l-2.6-2.6a1.5 1.5 0 0 1 0-2.2Z" />
    <path d="m9 10 5.5 5.5" />
  </svg>
);
export const IconSticker = (p: P) => (
  <svg {...base} {...p}>
    <path d="M20 12.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6.5L20 12.5Z" />
    <path d="M12.5 20v-5.5a2 2 0 0 1 2-2H20" />
    <path d="M8.5 10h.01M14 10h.01" />
  </svg>
);
export const IconHand = (p: P) => (
  <svg {...base} {...p}>
    <path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10V4.5a1.5 1.5 0 0 1 3 0V11M14 10.5V6a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7.5-6.5 7.5-3 0-4.4-1.4-6-4l-1.7-2.9a1.5 1.5 0 0 1 2.5-1.6L8 14" />
  </svg>
);
export const IconUndo = (p: P) => (
  <svg {...base} {...p}>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </svg>
);
export const IconShare = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 15V3.5M7.5 8 12 3.5 16.5 8" />
    <path d="M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12" />
  </svg>
);
export const IconLink = (p: P) => (
  <svg {...base} {...p}>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </svg>
);
export const IconDownload = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" />
  </svg>
);
export const IconQr = (p: P) => (
  <svg {...base} {...p}>
    <rect x="4" y="4" width="6" height="6" rx="1" />
    <rect x="14" y="4" width="6" height="6" rx="1" />
    <rect x="4" y="14" width="6" height="6" rx="1" />
    <path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2" />
  </svg>
);
export const IconBrush = (p: P) => (
  <svg {...base} {...p}>
    <path d="M18.5 3.5a2.1 2.1 0 0 1 3 3L13 15l-3-3 8.5-8.5Z" />
    <path d="M10 12c-2.5 0-4 1.5-4 4 0 1.5-1 2.5-2.5 3 3.5 1.5 9 1 9.5-4l-3-3Z" />
  </svg>
);
export const IconCrown = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 18 3 7l5 4 4-6 4 6 5-4-1 11Z" />
    <path d="M4 21h16" />
  </svg>
);

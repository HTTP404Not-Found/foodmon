import qrcode from "qrcode-generator";
import { decodeImage } from "../../image";
import { monthLabel, monthShort } from "../../social/month";
import { builtinStickerUrl } from "../../social/stickers";
import type { MonthlyVote } from "../../social/types";
import { TASTE, categoryLabel } from "../../types";

/**
 * 「本月最愛」分享圖卡（1080×1350，IG／LINE 貼文常用的 4:5）。
 * 只放名稱、類別、好不好吃、月份與邀請 QR Code；**不放收藏位置**（分享給誰都不會帶出你去過哪裡）。
 */
export interface CardInput {
  vote: Pick<MonthlyVote, "monthKey" | "name" | "category" | "taste" | "thumb">;
  ownerName: string;
  inviteUrl: string;
}

const W = 1080;
const H = 1350;

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error("圖片載入失敗"));
    im.src = src;
  });
}

function fitText(g: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight = 800): number {
  let s = size;
  for (; s > 24; s -= 2) {
    g.font = `${weight} ${s}px system-ui, "PingFang TC", "Noto Sans TC", sans-serif`;
    if (g.measureText(text).width <= maxW) break;
  }
  return s;
}

export async function renderFavoriteCard({ vote, ownerName, inviteUrl }: CardInput): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  // 背景與書頁
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#ffe7c2");
  bg.addColorStop(1, "#ffc98f");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#fffaf2";
  g.beginPath();
  g.roundRect(48, 48, W - 96, H - 96, 56);
  g.fill();
  g.setLineDash([14, 12]);
  g.strokeStyle = "#e9d6bf";
  g.lineWidth = 4;
  g.beginPath();
  g.roundRect(78, 78, W - 156, H - 156, 40);
  g.stroke();
  g.setLineDash([]);

  // 標題
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.fillStyle = "#1a6079";
  g.font = `800 34px system-ui, sans-serif`;
  g.fillText("Yum Catch・每月美食票選", W / 2, 150);
  const title = `${ownerName} 的 ${monthShort(vote.monthKey)}最愛`;
  fitText(g, title, W - 220, 72);
  g.fillStyle = "#3b2a1e";
  g.fillText(title, W / 2, 245);
  g.fillStyle = "#8a7766";
  g.font = `600 32px system-ui, sans-serif`;
  g.fillText(monthLabel(vote.monthKey), W / 2, 298);

  // 美食圖（白色外框＋陰影，像貼紙）
  const box = { x: 210, y: 340, w: 660, h: 510 };
  if (vote.thumb) {
    const d = await decodeImage(vote.thumb);
    try {
      const scale = Math.min(box.w / d.width, box.h / d.height);
      const w = d.width * scale;
      const h = d.height * scale;
      const x = box.x + (box.w - w) / 2;
      const y = box.y + (box.h - h) / 2;
      const sil = document.createElement("canvas");
      sil.width = Math.ceil(w);
      sil.height = Math.ceil(h);
      const sg = sil.getContext("2d")!;
      sg.drawImage(d.source, 0, 0, w, h);
      sg.globalCompositeOperation = "source-in";
      sg.fillStyle = "#fff";
      sg.fillRect(0, 0, w, h);
      g.save();
      g.shadowColor = "rgba(70,40,10,.28)";
      g.shadowBlur = 24;
      g.shadowOffsetY = 10;
      const r = 12;
      for (let a = 0; a < 16; a++) g.drawImage(sil, x + Math.cos((a / 16) * Math.PI * 2) * r, y + Math.sin((a / 16) * Math.PI * 2) * r);
      g.restore();
      g.drawImage(d.source, x, y, w, h);
    } finally {
      d.close();
    }
  }
  // 皇冠
  const crown = builtinStickerUrl("crown");
  if (crown) {
    const im = await loadImg(crown).catch(() => null);
    if (im) {
      g.save();
      g.translate(285, 385);
      g.rotate(-0.28);
      g.drawImage(im, -90, -90, 180, 180);
      g.restore();
    }
  }

  // 名稱緞帶
  const nameSize = fitText(g, vote.name, 720, 60);
  const tw = g.measureText(vote.name).width;
  const rw = tw + 120;
  const ry = 885;
  g.fillStyle = "#1a6079";
  g.beginPath();
  g.roundRect((W - rw) / 2, ry, rw, nameSize + 44, 20);
  g.fill();
  g.fillStyle = "#fff";
  g.font = `800 ${nameSize}px system-ui, "PingFang TC", "Noto Sans TC", sans-serif`;
  g.fillText(vote.name, W / 2, ry + nameSize + 14);

  g.fillStyle = "#6b5a4b";
  g.font = `600 34px system-ui, sans-serif`;
  const meta = `${categoryLabel(vote.category)}・${vote.taste ? TASTE[vote.taste].label : "尚未評價"}`;
  g.fillText(meta, W / 2, ry + nameSize + 96);

  // 邀請 QR
  const qr = qrcode(0, "M");
  qr.addData(inviteUrl);
  qr.make();
  const n = qr.getModuleCount();
  const qs = 150;
  const qx = W - 108 - qs;
  const qy = H - 108 - qs;
  g.fillStyle = "#fff";
  g.fillRect(qx - 10, qy - 10, qs + 20, qs + 20);
  const cell = qs / n;
  g.fillStyle = "#134a5e";
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (qr.isDark(r, col)) g.fillRect(qx + col * cell, qy + r * cell, Math.ceil(cell), Math.ceil(cell));
  g.textAlign = "left";
  g.fillStyle = "#3b2a1e";
  g.font = `800 34px system-ui, sans-serif`;
  g.fillText("掃描加我為好友", 120, H - 160);
  g.fillStyle = "#8a7766";
  g.font = `600 28px system-ui, sans-serif`;
  g.fillText("一起收集美食、互相推薦！", 120, H - 114);

  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("圖卡產生失敗"))), "image/png"));
}

import { cutoutUrl } from "../store";
import type { FoodRecord, Taste } from "../types";
import { friendFoodUrl } from "./store";
import type { FriendFood } from "./types";

/** 圖鑑相簿、地圖、收藏卡片共用的「一筆收藏」顯示資料（我的或朋友的都轉成這個） */
export interface FoodView {
  id: string;
  ownerId: string;
  name: string;
  category: string;
  taste?: Taste;
  note: string;
  tags: string[];
  imgUrl: string;
  lat: number;
  lng: number;
  createdAt: number;
}

export function myFoodView(f: FoodRecord, meId: string): FoodView {
  return {
    id: f.id,
    ownerId: meId,
    name: f.name,
    category: f.category,
    ...(f.taste ? { taste: f.taste } : {}),
    note: f.note,
    tags: f.tags,
    imgUrl: cutoutUrl(f),
    lat: f.location.lat,
    lng: f.location.lng,
    createdAt: f.createdAt,
  };
}

export function friendFoodView(f: FriendFood): FoodView {
  return {
    id: f.id,
    ownerId: f.ownerId,
    name: f.name,
    category: f.category,
    ...(f.taste ? { taste: f.taste } : {}),
    note: f.note,
    tags: f.tags,
    imgUrl: friendFoodUrl(f),
    lat: f.location.lat,
    lng: f.location.lng,
    createdAt: f.createdAt,
  };
}

/** 手帳排序：依收藏時間由舊到新（新增收藏只會加在最後，前面的頁不會位移，塗鴉才對得上） */
export const byOldest = (a: { createdAt: number; id: string }, b: { createdAt: number; id: string }) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

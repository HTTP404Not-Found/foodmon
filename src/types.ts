export type LocationSource = "gps" | "manual";

export interface FoodLocation {
  lat: number;
  lng: number;
  /** 水平精度（公尺）；手動選點時為 null */
  accuracy: number | null;
  source: LocationSource;
  /** 取得/選定位置的時間（ms） */
  at: number;
}

/**
 * 一筆食物 = 圖片 + 名稱 + 位置 的單一記錄，存成 IndexedDB 的同一列。
 * 地圖 pin、圖鑑牆、詳情頁都從這一份資料衍生，所以不會出現名稱/圖片/位置不一致。
 */
export interface FoodRecord {
  id: string;
  name: string;
  category: string;
  tags: string[];
  note: string;
  /** 去背後的透明 PNG */
  cutout: Blob;
  cutoutW: number;
  cutoutH: number;
  /** 縮小後的原始照片（JPEG），供「重新去背」使用 */
  original: Blob;
  location: FoodLocation;
  createdAt: number;
  updatedAt: number;
}

export type NewFood = Omit<FoodRecord, "id" | "createdAt" | "updatedAt">;

export type EditableFields = Pick<FoodRecord, "name" | "category" | "tags" | "note" | "location">;

export const NAME_MAX = 40;
export const NOTE_MAX = 500;
export const TAG_MAX = 12;

export const CATEGORIES = [
  { id: "unsure", label: "還不確定" },
  { id: "staple", label: "飯麵主食" },
  { id: "snack", label: "小吃點心" },
  { id: "dessert", label: "甜點" },
  { id: "drink", label: "飲料" },
  { id: "fruit", label: "水果" },
  { id: "veggie", label: "蔬菜" },
  { id: "meat", label: "肉類海鮮" },
  { id: "other", label: "其他" },
] as const;

export const TAG_PRESETS = ["辣", "甜", "鹹", "酸", "熱", "冷", "素"] as const;

export function categoryLabel(id: string): string {
  return CATEGORIES.find((c) => c.id === id)?.label ?? "還不確定";
}

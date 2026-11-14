import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { clearAllFoods, closeDb, getAllFoods, getFood } from "./db";
import {
  __resetStoreForTests,
  addFood,
  getFoodById,
  getState,
  initStore,
  normalizeName,
  removeFood,
  replaceCutout,
  updateFood,
  ValidationError,
} from "./store";
import type { NewFood } from "./types";

const png = (tag: string) => new Blob([`png-${tag}`], { type: "image/png" });
const jpg = (tag: string) => new Blob([`jpg-${tag}`], { type: "image/jpeg" });

const sample = (name = "牛肉麵"): NewFood => ({
  name,
  category: "staple",
  tags: ["熱", "鹹", "熱"],
  note: "  湯頭很濃  ",
  cutout: png("a"),
  cutoutW: 300,
  cutoutH: 200,
  original: jpg("a"),
  location: { lat: 25.033, lng: 121.5654, accuracy: 18, source: "gps", at: 1_700_000_000_000 },
});

async function blobText(b: Blob) {
  return await b.text();
}

beforeEach(async () => {
  await clearAllFoods();
  __resetStoreForTests();
  await initStore();
});

describe("名稱驗證", () => {
  it("去除前後空白並合併連續空白", () => {
    expect(normalizeName("  小籠  包 ")).toBe("小籠 包");
  });
  it("空名稱會被拒絕", () => {
    expect(() => normalizeName("   ")).toThrow(ValidationError);
  });
  it("超過 40 字會被拒絕", () => {
    expect(() => normalizeName("a".repeat(41))).toThrow(ValidationError);
    expect(normalizeName("a".repeat(40))).toHaveLength(40);
  });
});

describe("新增", () => {
  it("圖片、名稱、位置存在同一筆記錄，且已寫入資料庫", async () => {
    const rec = await addFood(sample());
    const inDb = await getFood(rec.id);
    expect(inDb).toBeTruthy();
    expect(inDb!.name).toBe("牛肉麵");
    expect(await blobText(inDb!.cutout)).toBe("png-a");
    expect(await blobText(inDb!.original)).toBe("jpg-a");
    expect(inDb!.location).toMatchObject({ lat: 25.033, lng: 121.5654, source: "gps" });
    expect(inDb!.tags).toEqual(["熱", "鹹"]); // 去重
    expect(inDb!.note).toBe("湯頭很濃"); // trim
    expect(getState().foods.map((f) => f.id)).toEqual([rec.id]);
  });

  it("名稱為空時不會寫入任何資料", async () => {
    await expect(addFood(sample("  "))).rejects.toThrow(ValidationError);
    expect(await getAllFoods()).toHaveLength(0);
    expect(getState().foods).toHaveLength(0);
  });

  it("座標不合法時拒絕", async () => {
    const bad = sample();
    bad.location.lat = 123;
    await expect(addFood(bad)).rejects.toThrow(ValidationError);
    expect(await getAllFoods()).toHaveLength(0);
  });

  it("多筆依新增時間新→舊排序", async () => {
    const a = await addFood(sample("A"));
    await new Promise((r) => setTimeout(r, 5));
    const b = await addFood(sample("B"));
    expect(getState().foods.map((f) => f.id)).toEqual([b.id, a.id]);
  });
});

describe("修改", () => {
  it("改名後，記憶體與資料庫的名稱、圖片、位置仍屬於同一筆", async () => {
    const rec = await addFood(sample());
    await updateFood(rec.id, { name: "紅燒牛肉麵" });
    const inDb = (await getFood(rec.id))!;
    expect(inDb.name).toBe("紅燒牛肉麵");
    expect(await blobText(inDb.cutout)).toBe("png-a");
    expect(inDb.location.lat).toBe(25.033);
    expect(getFoodById(rec.id)!.name).toBe("紅燒牛肉麵");
    expect(inDb.updatedAt).toBeGreaterThanOrEqual(inDb.createdAt);
  });

  it("改名為空會被拒絕且不動原資料", async () => {
    const rec = await addFood(sample());
    await expect(updateFood(rec.id, { name: " " })).rejects.toThrow(ValidationError);
    expect((await getFood(rec.id))!.name).toBe("牛肉麵");
  });

  it("重新去背只換圖片，名稱與位置不變", async () => {
    const rec = await addFood(sample());
    await replaceCutout(rec.id, png("b"), { w: 111, h: 222 });
    const inDb = (await getFood(rec.id))!;
    expect(await blobText(inDb.cutout)).toBe("png-b");
    expect(inDb.cutoutW).toBe(111);
    expect(inDb.name).toBe("牛肉麵");
    expect(inDb.location.lng).toBe(121.5654);
  });

  it("修改不存在的項目會丟出錯誤", async () => {
    await expect(updateFood("nope", { name: "x" })).rejects.toThrow();
  });
});

describe("刪除", () => {
  it("同時從資料庫與清單移除", async () => {
    const a = await addFood(sample("A"));
    const b = await addFood(sample("B"));
    await removeFood(a.id);
    expect(await getFood(a.id)).toBeUndefined();
    expect(getState().foods.map((f) => f.id)).toEqual([b.id]);
  });
});

describe("重新啟動後仍可讀取", () => {
  it("關閉連線並重置記憶體後，資料完整回來", async () => {
    const a = await addFood(sample("A"));
    await new Promise((r) => setTimeout(r, 5));
    const b = await addFood(sample("B"));
    await updateFood(b.id, { name: "B-改" });

    await closeDb(); // 模擬 App 被關閉
    __resetStoreForTests(); // 模擬記憶體清空
    expect(getState().foods).toHaveLength(0);

    await initStore(); // 重新開啟
    const foods = getState().foods;
    expect(foods.map((f) => f.name)).toEqual(["B-改", "A"]);
    expect(foods.map((f) => f.id)).toEqual([b.id, a.id]);
    for (const f of foods) {
      expect(f.cutout.size).toBeGreaterThan(0);
      expect(f.location.source).toBe("gps");
      expect(f.location.lat).toBe(25.033);
    }
  });
});

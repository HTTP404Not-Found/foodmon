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
import { STAR_COUNT, TASTE, starsOf, type NewFood } from "./types";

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

describe("coverage 欄位（獎勵系統用）", () => {
  it("新增時寫入的去背占比會存下來；沒有該欄位的舊資料也能正常讀寫", async () => {
    const withCov = await addFood({ ...sample("有占比"), coverage: 0.42 });
    expect((await getFood(withCov.id))?.coverage).toBe(0.42);
    const legacy = await addFood(sample("舊資料"));
    expect((await getFood(legacy.id))?.coverage).toBeUndefined();
    const edited = await updateFood(legacy.id, { name: "舊資料改名" });
    expect(edited.coverage).toBeUndefined();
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

describe("好不好吃與圖鑑星星", () => {
  it("新增時就可以帶好不好吃：存進資料庫、重啟後仍在；沒選則不會寫入欄位", async () => {
    const withTaste = await addFood({ ...sample(), name: "牛肉麵", taste: "good" });
    expect(withTaste.taste).toBe("good");
    expect((await getFood(withTaste.id))!.taste).toBe("good");
    const bad = await addFood({ ...sample(), name: "難吃的麵", taste: "bad" });
    expect((await getFood(bad.id))!.taste).toBe("bad");
    const without = await addFood({ ...sample(), name: "還沒吃" });
    expect("taste" in (await getFood(without.id))!).toBe(false);
  });

  it("新增時帶了不合法的好不好吃會被拒絕，且不會留下半筆資料", async () => {
    const before = (await getAllFoods()).length;
    await expect(addFood({ ...sample(), taste: "yummy" as never })).rejects.toThrow(ValidationError);
    expect((await getAllFoods()).length).toBe(before);
  });

  it("新增時沒有評價；設定後存進同一筆，清除後欄位會被移除", async () => {
    const rec = await addFood(sample());
    expect(rec.taste).toBeUndefined();
    await updateFood(rec.id, { taste: "good" });
    expect((await getFood(rec.id))!.taste).toBe("good");
    expect(getFoodById(rec.id)!.taste).toBe("good");
    await updateFood(rec.id, { taste: "bad" });
    expect((await getFood(rec.id))!.taste).toBe("bad");
    await updateFood(rec.id, { taste: null });
    expect("taste" in (await getFood(rec.id))!).toBe(false);
  });

  it("只改評價不會動到名稱、圖片、位置；改名也不會清掉評價", async () => {
    const rec = await addFood(sample());
    await updateFood(rec.id, { taste: "bad" });
    let inDb = (await getFood(rec.id))!;
    expect(inDb.name).toBe("牛肉麵");
    expect(await blobText(inDb.cutout)).toBe("png-a");
    expect(inDb.location.lat).toBe(25.033);
    await updateFood(rec.id, { name: "紅燒牛肉麵" });
    inDb = (await getFood(rec.id))!;
    expect(inDb.taste).toBe("bad");
  });

  it("不合法的評價被拒絕，原本的評價不變", async () => {
    const rec = await addFood(sample());
    await updateFood(rec.id, { taste: "good" });
    await expect(updateFood(rec.id, { taste: "yummy" as never })).rejects.toThrow(ValidationError);
    expect((await getFood(rec.id))!.taste).toBe("good");
  });

  it("星星規則集中在 TASTE：好吃＝1 星、不好吃＝4 星、未評價＝0 星，且不超過格數", () => {
    expect(starsOf("good")).toBe(1);
    expect(starsOf("bad")).toBe(4);
    expect(starsOf(undefined)).toBe(0);
    expect(starsOf("oops" as never)).toBe(0);
    for (const t of Object.values(TASTE)) expect(t.stars).toBeLessThanOrEqual(STAR_COUNT);
  });

  it("舊資料（沒有 taste 欄位）重新啟動後照常讀得到", async () => {
    const rec = await addFood(sample());
    await closeDb();
    __resetStoreForTests();
    await initStore();
    expect(getFoodById(rec.id)!.taste).toBeUndefined();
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

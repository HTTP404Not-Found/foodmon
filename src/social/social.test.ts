import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { clearAllFoods } from "../db";
import { __resetStoreForTests, addFood, getState as getFoodState, initStore, removeFood } from "../store";
import type { NewFood } from "../types";
import { DEMO_FRIENDS, DEMO_FRIEND_IDS, buildDemoSeed, demoFoodId } from "./demo";
import { fromHandle, pathD, simplify, stickerHandle, stickerHit, strokeHit, toNormalized, toPixels } from "./doodle";
import { INVITE_CODE_MAX, SocialError, decodeInvite, encodeInvite, extractInviteCode, initialOf, newHandle, normalizeSocialName } from "./identity";
import { canComment, canDecorate, canDeleteComment, canMoveDecor, canRemoveDecor, normalizeComment, sanitizeSticker, sanitizeStroke } from "./rules";
import { SOCIAL_DB, closeSocialDb, getAll } from "./sdb";
import { BUILTIN_KEYS, BUILTIN_STICKERS } from "./stickers";
import {
  __resetSocialForTests,
  addComment,
  addFriendFromInvite,
  addSticker,
  addStroke,
  commentCounts,
  commentsFor,
  decorFor,
  deleteComment,
  getSocial,
  initSocial,
  moveSticker,
  personById,
  removeDecor,
  removeDemoFriends,
  removeFriend,
  restoreDemoFriends,
  simulateDemoComment,
  simulateDemoSticker,
  updateMyName,
} from "./store";
import { albumSurface, foodSurface, parseSurface, type Comment, type Decoration, type StrokeData } from "./types";
import { byOldest } from "./views";

const OTHER = { id: "0f8fad5b-d9cb-469f-a165-70867728950e", handle: "yc-abcdef", name: "小明", avatar: { color: "#1a6079" } };

const sample = (name = "牛肉麵"): NewFood => ({
  name,
  category: "staple",
  tags: [],
  note: "",
  cutout: new Blob(["png"], { type: "image/png" }),
  cutoutW: 300,
  cutoutH: 200,
  original: new Blob(["jpg"], { type: "image/jpeg" }),
  location: { lat: 24.15, lng: 120.67, accuracy: 18, source: "gps", at: 1 },
});

const stroke = (pts = [0.1, 0.1, 0.5, 0.5]): StrokeData => ({ tool: "pen", color: "#2a2622", width: 0.012, pts });

/* ======================================================================= */

describe("邀請連結", () => {
  it("編碼後可以解回同樣的資料（含中文名字）", () => {
    const code = encodeInvite(OTHER);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(code.length).toBeLessThan(INVITE_CODE_MAX);
    expect(decodeInvite(code)).toEqual({ id: OTHER.id, handle: OTHER.handle, name: "小明", color: "#1a6079" });
  });

  it("可以從完整網址、#/invite/… 或單純代碼取出代碼", () => {
    const code = encodeInvite(OTHER);
    expect(extractInviteCode(`https://x.github.io/foodmon/#/invite/${code}`)).toBe(code);
    expect(extractInviteCode(`#/invite/${code}`)).toBe(code);
    expect(extractInviteCode(`  ${code}  `)).toBe(code);
  });

  const bad = (obj: unknown) => {
    let bin = "";
    for (const b of new TextEncoder().encode(JSON.stringify(obj))) bin += String.fromCharCode(b);
    return btoa(bin).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  };
  it.each([
    ["空字串", ""],
    ["非 base64 字元", "abc$%^"],
    ["不是 JSON", "bm90LWpzb24"],
    ["版本錯誤", bad({ v: 2, id: OTHER.id, h: "yc-abcdef", n: "a", c: "#123456" })],
    ["id 不是 UUID", bad({ v: 1, id: "x", h: "yc-abcdef", n: "a", c: "#123456" })],
    ["代碼含大寫或符號", bad({ v: 1, id: OTHER.id, h: "YC_<b>", n: "a", c: "#123456" })],
    ["名字是空白", bad({ v: 1, id: OTHER.id, h: "yc-abcdef", n: "   ", c: "#123456" })],
    ["名字太長", bad({ v: 1, id: OTHER.id, h: "yc-abcdef", n: "a".repeat(21), c: "#123456" })],
    ["太長", "a".repeat(INVITE_CODE_MAX + 1)],
  ])("拒絕壞掉的連結：%s", (_label, code) => {
    expect(() => decodeInvite(code)).toThrow(SocialError);
  });

  it("顏色不合法時改用預設色，名字的控制字元被移除", () => {
    const info = decodeInvite(bad({ v: 1, id: OTHER.id, h: "yc-abcdef", n: "a\u0000b\u202ec", c: "red;background:url(x)" }));
    expect(info.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(info.name).toBe("abc");
  });

  it("名字：去空白、長度上限；頭像字：第一個字", () => {
    expect(normalizeSocialName("  小  芋圓 ")).toBe("小 芋圓");
    expect(() => normalizeSocialName("")).toThrow("請輸入名字");
    expect(() => normalizeSocialName("字".repeat(21))).toThrow("最多 20");
    expect(initialOf("mochi")).toBe("M");
    expect(initialOf("小芋圓")).toBe("小");
    expect(initialOf("😋yum")).toBe("😋");
    expect(newHandle()).toMatch(/^yc-[a-z2-9]{6}$/);
  });
});

describe("權限規則", () => {
  const v = { meId: "me", friendIds: new Set(["f1"]) };
  it("朋友與自己可以留言、塗鴉；陌生人不行", () => {
    expect(canComment(v, "me")).toBe(true);
    expect(canComment(v, "f1")).toBe(true);
    expect(canComment(v, "stranger")).toBe(false);
    expect(canDecorate(v, "f1")).toBe(true);
    expect(canDecorate(v, "stranger")).toBe(false);
  });
  it("刪留言：作者或收藏擁有者；刪塗鴉：作者或畫布擁有者；移動：只有作者", () => {
    expect(canDeleteComment(v, { authorId: "me", ownerId: "f1" })).toBe(true);
    expect(canDeleteComment(v, { authorId: "f1", ownerId: "me" })).toBe(true);
    expect(canDeleteComment(v, { authorId: "f1", ownerId: "f1" })).toBe(false);
    expect(canRemoveDecor(v, { authorId: "f1", ownerId: "me" })).toBe(true);
    expect(canRemoveDecor(v, { authorId: "f1", ownerId: "f1" })).toBe(false);
    expect(canMoveDecor(v, { authorId: "f1" })).toBe(false);
    expect(canMoveDecor(v, { authorId: "me" })).toBe(true);
  });
  it("留言內容：去空白、最多 200 字、連續換行最多 2 個", () => {
    expect(normalizeComment("  hi \r\n\r\n\r\n\r\nthere ")).toBe("hi \n\nthere");
    expect(() => normalizeComment("   ")).toThrow("請輸入留言內容");
    expect(() => normalizeComment("字".repeat(201))).toThrow("最多 200");
    expect(normalizeComment("字".repeat(200))).toHaveLength(200);
  });
  it("筆畫驗證：座標夾在 0～1、粗細有上下限、顏色與筆種必須在清單內", () => {
    const s = sanitizeStroke({ tool: "pen", color: "#2a2622", width: 9, pts: [-1, 2, 0.123456, 0.5] });
    expect(s.pts).toEqual([0, 1, 0.1235, 0.5]);
    expect(s.width).toBe(0.05);
    expect(() => sanitizeStroke({ ...stroke(), color: "url(javascript:1)" })).toThrow(SocialError);
    expect(() => sanitizeStroke({ ...stroke(), tool: "laser" as "pen" })).toThrow(SocialError);
    expect(() => sanitizeStroke({ ...stroke(), pts: [0.1, 0.2, 0.3] })).toThrow(SocialError);
    expect(() => sanitizeStroke({ ...stroke(), pts: [0.1, NaN] })).toThrow(SocialError);
    expect(() => sanitizeStroke({ ...stroke(), pts: new Array(2002).fill(0.5) })).toThrow("太長");
  });
  it("貼圖驗證：內建貼圖必須存在、角度轉到 -180～180、大小有上下限", () => {
    const s = sanitizeSticker({ ref: { type: "builtin", key: "heart" }, x: 2, y: -1, size: 5, rot: 350 }, BUILTIN_KEYS);
    expect(s).toEqual({ ref: { type: "builtin", key: "heart" }, x: 1, y: 0, size: 0.7, rot: -10 });
    expect(() => sanitizeSticker({ ref: { type: "builtin", key: "nope" }, x: 0, y: 0, size: 0.2, rot: 0 }, BUILTIN_KEYS)).toThrow(SocialError);
    expect(BUILTIN_STICKERS.length).toBeGreaterThanOrEqual(12);
    for (const st of BUILTIN_STICKERS) expect(st.svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 100 100">/);
  });
});

describe("塗鴉幾何", () => {
  it("點簡化保留頭尾、丟掉太密的點", () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({ x: i * 0.5, y: 0 }));
    const s = simplify(pts, 2.5);
    expect(s[0]).toEqual(pts[0]);
    expect(s[s.length - 1]).toEqual(pts[49]);
    expect(s.length).toBeLessThan(15);
  });
  it("像素 ↔ 相對座標互轉", () => {
    const n = toNormalized([{ x: 50, y: 100 }], 200, 400);
    expect(n).toEqual([0.25, 0.25]);
    expect(toPixels(n, 400, 800)).toEqual([{ x: 100, y: 200 }]);
  });
  it("path：一點也畫得出來；多點用平滑曲線", () => {
    expect(pathD([{ x: 1, y: 2 }])).toMatch(/^M1 2/);
    expect(pathD([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }])).toContain("Q");
  });
  it("橡皮擦碰撞：筆畫附近才算碰到", () => {
    const s = stroke([0, 0.5, 1, 0.5]);
    expect(strokeHit({ x: 50, y: 52 }, s, 100, 100, 4)).toBe(true);
    expect(strokeHit({ x: 50, y: 70 }, s, 100, 100, 4)).toBe(false);
  });
  it("貼圖：旋轉後的範圍判斷、右下角控制點、拖曳控制點換算大小與角度", () => {
    const st = { ref: { type: "builtin" as const, key: "heart" }, x: 0.5, y: 0.5, size: 0.2, rot: 0 };
    expect(stickerHit({ x: 59, y: 59 }, st, 100, 100)).toBe(true);
    expect(stickerHit({ x: 62, y: 50 }, st, 100, 100)).toBe(false);
    const h = stickerHandle(st, 100, 100);
    expect(h.x).toBeCloseTo(60);
    expect(h.y).toBeCloseTo(60);
    const r = fromHandle(st, { x: 50, y: 70 }, 100, 100); // 拖到正下方：轉 45°
    expect(r.rot).toBeCloseTo(45);
    expect(r.size).toBeCloseTo((20 * Math.SQRT2) / 100);
    const rotated = { ...st, rot: 45 };
    expect(stickerHit({ x: 50, y: 63 }, rotated, 100, 100)).toBe(true); // 轉 45° 後菱形的下角
  });
});

describe("畫布字串與示範資料", () => {
  it("畫布字串可以互轉；不合法的回傳 null", () => {
    expect(parseSurface(albumSurface("u1", 3))).toEqual({ type: "album", ownerId: "u1", page: 3 });
    expect(parseSurface(foodSurface("u1", "f1"))).toEqual({ type: "food", ownerId: "u1", foodId: "f1" });
    expect(parseSurface("album:u1:-1")).toBeNull();
    expect(parseSurface("hack:a:b")).toBeNull();
  });
  it("示範資料：4 位朋友各 3 道收藏，id 固定（重複產生一樣）、位置在錨點附近、塗鴉資料都通過驗證", () => {
    const a = buildDemoSeed({ lat: 24, lng: 120 }, 1_800_000_000_000);
    const b = buildDemoSeed({ lat: 24, lng: 120 }, 1_800_000_000_000);
    expect(a.friends.map((f) => f.id)).toEqual(b.friends.map((f) => f.id));
    expect(a.friends).toHaveLength(4);
    expect(a.foods).toHaveLength(12);
    for (const f of a.foods) {
      expect(Math.abs(f.location.lat - 24)).toBeLessThan(0.03);
      expect(Math.abs(f.location.lng - 120)).toBeLessThan(0.03);
      expect(f.image.kind).toBe("svg");
    }
    for (const d of a.decor) {
      if (d.kind === "stroke") expect(sanitizeStroke(d.data)).toEqual(d.data);
      else expect(sanitizeSticker(d.data, BUILTIN_KEYS)).toEqual(d.data);
      expect(parseSurface(d.surface)).not.toBeNull();
    }
    const foodIds = new Set(a.foods.map((f) => `${f.ownerId}|${f.id}`));
    for (const c of a.comments) expect(foodIds.has(`${c.ownerId}|${c.foodId}`)).toBe(true);
  });
  it("手帳排序：由舊到新，時間相同時用 id 決定（每台裝置順序一致）", () => {
    const list = [
      { id: "b", createdAt: 2 },
      { id: "a", createdAt: 2 },
      { id: "c", createdAt: 1 },
    ].sort(byOldest);
    expect(list.map((x) => x.id)).toEqual(["c", "a", "b"]);
  });
});

/* ======================================================================= */

async function freshSocial() {
  await closeSocialDb();
  await new Promise<void>((res) => {
    const r = indexedDB.deleteDatabase(SOCIAL_DB);
    r.onsuccess = r.onerror = r.onblocked = () => res();
  });
  __resetSocialForTests();
  await initSocial();
}

describe("交友 store（本機示範後端）", () => {
  beforeEach(async () => {
    await clearAllFoods();
    __resetStoreForTests();
    await initStore();
    await freshSocial();
  });

  it("第一次啟動：自動產生免註冊身分，並加入 4 位示範朋友", async () => {
    const s = getSocial();
    expect(s.ready).toBe(true);
    expect(s.error).toBeNull();
    expect(s.me?.handle).toMatch(/^yc-/);
    expect(s.friends.map((f) => f.source)).toEqual(["demo", "demo", "demo", "demo"]);
    expect(s.foods).toHaveLength(12);
  });

  it("重新啟動：身分不變、示範朋友不會重複加入", async () => {
    const id = getSocial().me!.id;
    await closeSocialDb();
    __resetSocialForTests();
    await initSocial();
    expect(getSocial().me!.id).toBe(id);
    expect(getSocial().friends).toHaveLength(4);
    expect(await getAll("ffoods")).toHaveLength(12);
  });

  it("改名：驗證後存檔；重新啟動仍在", async () => {
    await updateMyName("  WAI ");
    await expect(updateMyName("")).rejects.toThrow("請輸入名字");
    await closeSocialDb();
    __resetSocialForTests();
    await initSocial();
    expect(getSocial().me!.name).toBe("WAI");
  });

  it("用邀請連結加朋友：成功、重複加入不會變兩筆、自己的連結被拒、壞連結被拒", async () => {
    const link = `https://example.github.io/app/#/invite/${encodeInvite(OTHER)}`;
    const r1 = await addFriendFromInvite(link);
    expect(r1.status).toBe("added");
    expect(r1.friend.source).toBe("invite");
    const r2 = await addFriendFromInvite(link);
    expect(r2.status).toBe("exists");
    expect(getSocial().friends.filter((f) => f.id === OTHER.id)).toHaveLength(1);
    await expect(addFriendFromInvite(encodeInvite(getSocial().me!))).rejects.toMatchObject({ code: "SELF" });
    await expect(addFriendFromInvite("garbage!!")).rejects.toMatchObject({ code: "BAD_INVITE" });
  });

  it("留言：朋友的收藏可以留言、陌生人不行、找不到收藏不行；刪除規則；我的收藏也能留言", async () => {
    const taro = DEMO_FRIENDS[0];
    const fid = demoFoodId(taro.handle, "bubbletea");
    const before = commentsFor(taro.id, fid).length;
    const c = await addComment(taro.id, fid, "  看起來好喝  ");
    expect(c.text).toBe("看起來好喝");
    expect(commentsFor(taro.id, fid)).toHaveLength(before + 1);
    await expect(addComment(OTHER.id, "x", "hi")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(addComment(taro.id, "nope", "hi")).rejects.toMatchObject({ code: "NOT_FOUND" });
    // 別人在別人收藏上的留言，我不能刪
    const ken = DEMO_FRIENDS[1];
    const others = commentsFor(taro.id, fid).find((x) => x.authorId === ken.id)!;
    await expect(deleteComment(others.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await deleteComment(c.id);
    expect(commentsFor(taro.id, fid).some((x) => x.id === c.id)).toBe(false);
    // 我的收藏
    const mine = await addFood(sample());
    const me = getSocial().me!;
    await addComment(me.id, mine.id, "自己留言");
    expect(commentCounts(me.id).get(mine.id)).toBe(1);
  });

  it("模擬朋友留言／貼貼圖：我可以刪除朋友在我收藏與頁面上的東西，但不能移動朋友的貼圖", async () => {
    await expect(simulateDemoComment()).rejects.toMatchObject({ code: "NOT_FOUND" });
    const mine = await addFood(sample());
    const me = getSocial().me!;
    const { friend } = await simulateDemoComment();
    const c = commentsFor(me.id, mine.id)[0] as Comment;
    expect(c.authorId).toBe(friend.id);
    await deleteComment(c.id);
    expect(commentsFor(me.id, mine.id)).toHaveLength(0);
    await simulateDemoSticker();
    const d = decorFor(albumSurface(me.id, 0))[0] as Decoration;
    expect(d.authorId).not.toBe(me.id);
    await expect(moveSticker(d.id, { x: 0.1, y: 0.1, size: 0.2, rot: 0 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await removeDecor([d.id])).toBe(1);
  });

  it("塗鴉：我的頁面與朋友頁面都能畫；陌生人頁面不行；資料會被清理；別人畫在別人頁面上的我刪不掉", async () => {
    const me = getSocial().me!;
    const taro = DEMO_FRIENDS[0];
    const mine = await addStroke(albumSurface(me.id, 0), { ...stroke([-0.5, 0.2, 0.333333, 1.5]) });
    expect(mine.kind === "stroke" && mine.data.pts).toEqual([0, 0.2, 0.3333, 1]);
    await addStroke(albumSurface(taro.id, 0), stroke());
    await expect(addStroke(albumSurface(OTHER.id, 0), stroke())).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(addStroke("bogus", stroke())).rejects.toMatchObject({ code: "DECOR" });
    await expect(addStroke(foodSurface(taro.id, "missing"), stroke())).rejects.toMatchObject({ code: "NOT_FOUND" });
    // 小芋圓自己畫在她頁面上的東西，我不能刪
    const hers = decorFor(albumSurface(taro.id, 0)).filter((d) => d.authorId === taro.id).map((d) => d.id);
    expect(await removeDecor(hers)).toBe(0);
  });

  it("貼圖：可以貼內建貼圖與自己的美食；移動自己的；美食刪除後貼圖跟著消失", async () => {
    const me = getSocial().me!;
    const mine = await addFood(sample("珍奶"));
    const s1 = await addSticker(albumSurface(me.id, 0), { ref: { type: "builtin", key: "star" }, x: 0.5, y: 0.5, size: 0.2, rot: 0 });
    await moveSticker(s1.id, { x: 0.3, y: 0.4, size: 0.3, rot: 370 });
    const moved = getSocial().decor.find((d) => d.id === s1.id)!;
    expect(moved.kind === "sticker" && [moved.data.x, moved.data.y, moved.data.size, moved.data.rot]).toEqual([0.3, 0.4, 0.3, 10]);
    const s2 = await addSticker(albumSurface(DEMO_FRIENDS[1].id, 0), { ref: { type: "food", ownerId: me.id, foodId: mine.id }, x: 0.5, y: 0.5, size: 0.2, rot: 0 });
    await addStroke(foodSurface(me.id, mine.id), stroke());
    await addComment(me.id, mine.id, "hi");
    await removeFood(mine.id);
    await new Promise((r) => setTimeout(r, 20));
    expect(getSocial().decor.some((d) => d.id === s2.id)).toBe(false);
    expect(decorFor(foodSurface(me.id, mine.id))).toHaveLength(0);
    expect(commentsFor(me.id, mine.id)).toHaveLength(0);
    expect((await getAll<Decoration>("decor")).some((d) => d.id === s2.id)).toBe(false);
    await expect(addSticker(albumSurface(me.id, 0), { ref: { type: "food", ownerId: me.id, foodId: mine.id }, x: 0.5, y: 0.5, size: 0.2, rot: 0 })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("移除朋友：他的收藏、他留的留言與塗鴉、大家在他收藏上的東西一起移除；可以再加回示範朋友", async () => {
    const taro = DEMO_FRIENDS[0];
    const ken = DEMO_FRIENDS[1];
    await addComment(taro.id, demoFoodId(taro.handle, "bubbletea"), "我的留言");
    await removeFriend(ken.id);
    const s = getSocial();
    expect(s.friends.some((f) => f.id === ken.id)).toBe(false);
    expect(s.foods.some((f) => f.ownerId === ken.id)).toBe(false);
    expect(s.comments.some((c) => c.authorId === ken.id || c.ownerId === ken.id)).toBe(false);
    expect(s.decor.some((d) => d.authorId === ken.id || d.ownerId === ken.id)).toBe(false);
    expect(s.comments.some((c) => c.text === "我的留言")).toBe(true);
    expect(personById(ken.id).known).toBe(false);
    await removeDemoFriends();
    expect(getSocial().friends.filter((f) => DEMO_FRIEND_IDS.has(f.id))).toHaveLength(0);
    expect(getSocial().foods).toHaveLength(0);
    await restoreDemoFriends();
    expect(getSocial().friends).toHaveLength(4);
    expect(getSocial().foods).toHaveLength(12);
    expect(getSocial().comments.some((c) => c.text === "我的留言")).toBe(false); // 被移除時一起刪掉的不會回來
  });

  it("示範朋友的位置放在我最近一筆收藏附近", async () => {
    await addFood(sample());
    await freshSocial();
    const f = getSocial().foods[0];
    expect(Math.abs(f.location.lat - getFoodState().foods[0].location.lat)).toBeLessThan(0.03);
  });
});

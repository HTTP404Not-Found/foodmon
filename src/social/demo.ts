import { DEMO_ART } from "./demoArt";
import { monthKeyOf } from "./month";
import { albumSurface, foodSurface, type Comment, type Decoration, type Friend, type FriendFood, type FriendVote, type Recommendation, type StrokeData } from "./types";
import type { Taste } from "../types";

/**
 * 示範朋友（假資料）。
 * 這些人、收藏、留言、塗鴉都是虛構的，畫面上一律標「示範」。
 * 位置放在「你最近一筆收藏」附近（沒有收藏時放在台北市），方便在地圖上看到。
 */

export const DEMO_TAG = "示範";

interface DemoFoodSpec {
  key: keyof typeof DEMO_ART;
  name: string;
  category: string;
  taste?: Taste;
  note: string;
  tags: string[];
  /** 相對錨點的位移（度） */
  d: [number, number];
  /** 幾天前收藏 */
  daysAgo: number;
}

interface DemoFriendSpec {
  id: string;
  handle: string;
  name: string;
  color: string;
  foods: DemoFoodSpec[];
}

export const DEMO_FRIENDS: DemoFriendSpec[] = [
  {
    id: "d0000000-0000-4000-8000-000000000001",
    handle: "demo-taro",
    name: "小芋圓",
    color: "#b8456f",
    foods: [
      { key: "bubbletea", name: "黑糖珍珠鮮奶", category: "drink", taste: "good", note: "半糖少冰剛剛好", tags: ["甜", "冷"], d: [0.006, 0.004], daysAgo: 9 },
      { key: "daifuku", name: "草莓大福", category: "dessert", taste: "good", note: "草莓超大顆！", tags: ["甜"], d: [-0.004, 0.011], daysAgo: 5 },
      { key: "douhua", name: "花生豆花", category: "dessert", note: "", tags: ["甜", "熱"], d: [0.012, -0.006], daysAgo: 1 },
    ],
  },
  {
    id: "d0000000-0000-4000-8000-000000000002",
    handle: "demo-ken",
    name: "阿Ken",
    color: "#1f7c99",
    foods: [
      { key: "beefnoodle", name: "紅燒牛肉麵", category: "staple", taste: "good", note: "湯頭很濃，牛肉軟", tags: ["鹹", "熱"], d: [-0.009, -0.005], daysAgo: 12 },
      { key: "chicken", name: "鹽酥雞", category: "snack", taste: "good", note: "九層塔要多", tags: ["鹹", "辣"], d: [-0.014, 0.003], daysAgo: 6 },
      { key: "corn", name: "烤玉米", category: "veggie", taste: "bad", note: "醬太鹹了", tags: ["鹹"], d: [-0.003, -0.016], daysAgo: 2 },
    ],
  },
  {
    id: "d0000000-0000-4000-8000-000000000003",
    handle: "demo-mochi",
    name: "Mochi 麻糬",
    color: "#3f7d3f",
    foods: [
      { key: "nigiri", name: "鮭魚握壽司", category: "meat", taste: "good", note: "", tags: ["冷"], d: [0.016, 0.012], daysAgo: 8 },
      { key: "mangoice", name: "芒果雪花冰", category: "dessert", taste: "good", note: "夏天必吃", tags: ["甜", "冷"], d: [0.009, 0.019], daysAgo: 4 },
      { key: "watermelon", name: "西瓜", category: "fruit", note: "", tags: ["甜"], d: [0.021, 0.002], daysAgo: 0 },
    ],
  },
  {
    id: "d0000000-0000-4000-8000-000000000004",
    handle: "demo-boba",
    name: "珍奶星人",
    color: "#a8680f",
    foods: [
      { key: "xiaolongbao", name: "小籠包", category: "snack", taste: "good", note: "小心燙！", tags: ["熱"], d: [-0.018, 0.015], daysAgo: 11 },
      { key: "pizza", name: "臘腸披薩", category: "other", taste: "bad", note: "餅皮有點硬", tags: ["鹹"], d: [-0.011, 0.022], daysAgo: 7 },
      { key: "donut", name: "彩糖甜甜圈", category: "dessert", note: "", tags: ["甜"], d: [-0.022, 0.008], daysAgo: 3 },
    ],
  },
];

export const DEMO_FRIEND_IDS: ReadonlySet<string> = new Set(DEMO_FRIENDS.map((f) => f.id));
export const demoFoodId = (handle: string, key: string) => `${handle}-${key}`;
export const DEFAULT_ANCHOR = { lat: 25.0418, lng: 121.5436 }; // 台北市（沒有任何收藏時）

const DAY = 86_400_000;

/** 手繪感的愛心筆畫（0～1 相對座標），cx/cy/r 也是相對值 */
function heartPts(cx: number, cy: number, r: number, aspect: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i <= 40; i++) {
    const t = (i / 40) * Math.PI * 2;
    const x = 16 * Math.sin(t) ** 3;
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    pts.push(cx + (x / 17) * r, cy + ((y / 17) * r) / aspect);
  }
  return pts;
}
/** 波浪底線 */
function wavePts(x0: number, x1: number, y: number, amp: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    pts.push(x0 + (x1 - x0) * t, y + Math.sin(t * Math.PI * 4) * amp);
  }
  return pts;
}
/** 箭頭：一條弧線＋兩撇 */
function arrowStrokes(x0: number, y0: number, x1: number, y1: number, aspect: number): number[][] {
  const line: number[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const bx = x0 + (x1 - x0) * t;
    const by = y0 + (y1 - y0) * t - Math.sin(t * Math.PI) * 0.05;
    line.push(bx, by);
  }
  // 箭頭兩撇用「畫面上的」角度算（書頁高約為寬的 aspect 倍，y 要換算），兩撇才會對稱
  const ex = line[line.length - 2] - line[line.length - 4];
  const ey = (line[line.length - 1] - line[line.length - 3]) * aspect;
  const ang = Math.atan2(ey, ex);
  const h = 0.045;
  const head = (da: number) => [x1, y1, x1 - h * Math.cos(ang + da), y1 - (h * Math.sin(ang + da)) / aspect];
  const a1 = head(-0.55);
  const a2 = head(0.55);
  return [line, a1, a2];
}

const r4 = (n: number) => Math.round(n * 10000) / 10000;
const clean = (pts: number[]) => pts.map((v) => r4(Math.min(1, Math.max(0, v))));

export interface DemoSeed {
  friends: Friend[];
  foods: FriendFood[];
  comments: Comment[];
  decor: Decoration[];
}

/** 產生全部示範資料（純函式：同樣的錨點與時間，產生同樣的 id，重複寫入不會變多筆） */
export function buildDemoSeed(anchor: { lat: number; lng: number }, now: number): DemoSeed {
  const friends: Friend[] = [];
  const foods: FriendFood[] = [];
  const comments: Comment[] = [];
  const decor: Decoration[] = [];
  DEMO_FRIENDS.forEach((f, fi) => {
    friends.push({ id: f.id, handle: f.handle, name: f.name, avatar: { color: f.color }, source: "demo", addedAt: now - (20 - fi) * DAY });
    for (const sp of f.foods) {
      foods.push({
        id: demoFoodId(f.handle, sp.key),
        ownerId: f.id,
        name: sp.name,
        category: sp.category,
        ...(sp.taste ? { taste: sp.taste } : {}),
        note: sp.note,
        tags: sp.tags,
        image: { kind: "svg", svg: DEMO_ART[sp.key] },
        location: { lat: anchor.lat + sp.d[0], lng: anchor.lng + sp.d[1] },
        createdAt: now - sp.daysAgo * DAY - fi * 3_600_000,
      });
    }
  });

  const [taro, ken, mochi, boba] = DEMO_FRIENDS;
  const say = (owner: DemoFriendSpec, key: string, author: DemoFriendSpec, text: string, minsAgo: number): Comment => ({
    id: `demo-c-${owner.handle}-${key}-${author.handle}-${minsAgo}`,
    ownerId: owner.id,
    foodId: demoFoodId(owner.handle, key),
    authorId: author.id,
    text,
    createdAt: now - minsAgo * 60_000,
  });
  comments.push(
    say(taro, "bubbletea", ken, "這家我也愛！下次一起去", 300),
    say(taro, "bubbletea", taro, "好啊～週末？", 240),
    say(ken, "beefnoodle", boba, "看起來好讚，在哪裡？", 900),
    say(ken, "chicken", mochi, "半夜看到好餓 😭", 60),
    say(mochi, "mangoice", taro, "芒果好大塊！", 1500),
    say(boba, "pizza", ken, "我覺得還不錯耶", 2000),
  );

  // 每位示範朋友的圖鑑第 1 頁（手帳排序，第一頁＝最早的 6 道）都有一點塗鴉，示範手帳風的樣子
  const colors = ["#d6453d", "#1a6079", "#e2669a", "#f08a24"];
  DEMO_FRIENDS.forEach((f, fi) => {
    const surface = albumSurface(f.id, 0);
    const mk = (n: number, data: StrokeData): Decoration => ({ id: `demo-d-${f.handle}-${n}`, surface, ownerId: f.id, authorId: f.id, kind: "stroke", data, createdAt: now - 3_600_000 + n });
    const color = colors[fi % colors.length];
    decor.push(mk(1, { tool: "pen", color, width: 0.012, pts: clean(heartPts(0.3, 0.84, 0.08, 1.35)) }));
    decor.push(mk(2, { tool: "marker", color: "#f2b01e", width: 0.03, pts: clean(wavePts(0.08, 0.42, 0.355, 0.006)) }));
    arrowStrokes(0.44, 0.6, 0.64, 0.62, 1.35).forEach((pts, i) => decor.push(mk(3 + i, { tool: "pen", color: "#2a2622", width: 0.01, pts: clean(pts) })));
    decor.push({
      id: `demo-d-${f.handle}-s1`,
      surface,
      ownerId: f.id,
      authorId: f.id,
      kind: "sticker",
      data: { ref: { type: "builtin", key: ["yum", "haochi", "bichi", "tui"][fi] }, x: 0.78, y: 0.6, size: 0.24, rot: -8 + fi * 5 },
      createdAt: now - 3_500_000,
    });
    decor.push({
      id: `demo-d-${f.handle}-s2`,
      surface,
      ownerId: f.id,
      authorId: f.id,
      kind: "sticker",
      data: { ref: { type: "builtin", key: fi % 2 ? "tape" : "tape-pink" }, x: 0.25, y: 0.04, size: 0.3, rot: 0 },
      createdAt: now - 3_400_000,
    });
  });
  // 朋友之間也會在對方頁面上貼東西（示範「朋友也能在我的頁面上畫」）
  decor.push({
    id: "demo-d-taro-from-ken",
    surface: albumSurface(taro.id, 0),
    ownerId: taro.id,
    authorId: ken.id,
    kind: "sticker",
    data: { ref: { type: "builtin", key: "heart" }, x: 0.72, y: 0.86, size: 0.16, rot: 12 },
    createdAt: now - 1_800_000,
  });
  // 詳情頁的塗鴉
  decor.push({
    id: "demo-d-mochi-food-1",
    surface: foodSurface(mochi.id, demoFoodId(mochi.handle, "mangoice")),
    ownerId: mochi.id,
    authorId: mochi.id,
    kind: "sticker",
    data: { ref: { type: "builtin", key: "sparkle" }, x: 0.82, y: 0.2, size: 0.22, rot: 0 },
    createdAt: now - 1_000_000,
  });
  decor.push({
    id: "demo-d-mochi-food-2",
    surface: foodSurface(mochi.id, demoFoodId(mochi.handle, "mangoice")),
    ownerId: mochi.id,
    authorId: mochi.id,
    kind: "stroke",
    data: { tool: "pen", color: "#e2669a", width: 0.012, pts: clean(heartPts(0.16, 0.22, 0.08, 1)) },
    createdAt: now - 999_000,
  });
  return { friends, foods, comments, decor };
}

/** 「模擬朋友留言」用的句子（示範工具） */
export const DEMO_REPLIES = ["看起來好好吃！", "這家在哪裡？我也想去", "下次帶我去～", "哇，收藏了！", "顏色好漂亮", "我上週也吃了這個 😋"];
export const DEMO_STICKER_KEYS = ["heart", "star", "yum", "sparkle", "drool", "crown"];

/* ---------------- 每月票選的示範資料 ---------------- */

/** 每位示範朋友的「最愛」是哪一道（月份＝那道美食的收藏月份） */
const DEMO_FAVORITES: Record<string, keyof typeof DEMO_ART> = {
  "demo-taro": "daifuku",
  "demo-ken": "beefnoodle",
  "demo-mochi": "mangoice",
  "demo-boba": "xiaolongbao",
};
const DEMO_RECS: { handle: string; message: string }[] = [
  { handle: "demo-taro", message: "這個月吃過最好吃的！草莓超甜，推薦你去吃" },
  { handle: "demo-mochi", message: "芒果超大塊，夏天一定要吃 🥭" },
];

/**
 * 示範朋友的每月最愛，以及他們「推薦給我」的推薦（假資料，畫面上標示範）。
 * 依資料庫裡示範收藏的實際時間計算，所以舊版已加入的示範朋友升級後也對得上。
 */
export function buildDemoMonthly(foods: readonly FriendFood[], meId: string, now: number): { fvotes: FriendVote[]; recs: Recommendation[] } {
  const fvotes: FriendVote[] = [];
  const recs: Recommendation[] = [];
  for (const f of DEMO_FRIENDS) {
    const food = foods.find((x) => x.ownerId === f.id && x.id === demoFoodId(f.handle, DEMO_FAVORITES[f.handle]));
    if (!food) continue;
    const monthKey = monthKeyOf(food.createdAt);
    fvotes.push({ id: `${f.id}|${monthKey}`, ownerId: f.id, monthKey, foodId: food.id, votedAt: Math.min(now, food.createdAt + 3_600_000) });
    const rec = DEMO_RECS.find((r) => r.handle === f.handle);
    if (rec && meId)
      recs.push({
        id: `${f.id}|${meId}|${monthKey}`,
        fromId: f.id,
        toId: meId,
        monthKey,
        foodId: food.id,
        name: food.name,
        category: food.category,
        message: rec.message,
        createdAt: Math.min(now, food.createdAt + 7_200_000),
      });
  }
  return { fvotes, recs };
}

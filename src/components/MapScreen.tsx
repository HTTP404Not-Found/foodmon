import L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { isGeoGranted, locate, type Fix } from "../geo";
import { go } from "../router";
import { initialOf } from "../social/identity";
import { myPhotoUrl, personById, useSocial } from "../social/store";
import { friendFoodView, myFoodView, type FoodView } from "../social/views";
import { monthKeyOf, shouldPrompt } from "../social/month";
import { candidatesOf, effectiveNow, myVote } from "../social/monthly";
import { dayKeyOf } from "../rewards/time";
import { MonthlyPrompt } from "./monthly/MonthlyPrompt";
import { consumeJustAdded, cutoutUrl, getState, useFoods } from "../store";
import { categoryLabel, type FoodRecord } from "../types";
import { toast } from "../ui";
import { EmptyState, Banner, Sticker } from "./common";
import { IconFork, IconLocate } from "./icons";
import { WORLD_VIEW, createMap, disposeMap, loadSavedView, meIcon, pinIcon, saveView } from "./leafletKit";
import { FoodSheet } from "./social/FoodSheet";
import { FriendPicker, viewLabel, type MapView } from "./social/FriendPicker";
import { Avatar } from "./social/parts";

interface Props {
  /** 有其他疊層（新增流程、邀請卡片）時不跳月底卡片 */
  suppressPrompt?: boolean;
  /** #/map?prompt=monthly：示範用，不管日期直接預覽月底卡片 */
  previewPrompt?: boolean;
  focusId?: string;
  /** #/map?friend=<id|all>：從朋友圖鑑「在地圖上看」進來 */
  friendView?: string;
}

// 切換畫面後回到地圖，維持剛才選的朋友（只存在記憶體）
let rememberedView: MapView = "me";

/** 月底卡片「今天已經跳過」：存台北時間日期，每天最多跳一次 */
const PROMPT_KEY = "yc.monthlyPromptDay";
const readPromptDay = () => {
  try {
    return localStorage.getItem(PROMPT_KEY);
  } catch {
    return null;
  }
};
const writePromptDay = (d: string) => {
  try {
    localStorage.setItem(PROMPT_KEY, d);
  } catch {
    /* 無痕模式等存不了：最多就是同一天會再跳一次 */
  }
};

export function MapScreen({ focusId, friendView, suppressPrompt, previewPrompt }: Props) {
  const { foods, ready, error } = useFoods();
  const social = useSocial();
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markers = useRef(new Map<string, { marker: L.Marker; sig: string }>());
  const meLayer = useRef<L.LayerGroup | null>(null);
  const stopLocate = useRef<(() => void) | null>(null);
  const didAutoFit = useRef(false);
  const [locating, setLocating] = useState(false);
  const [success, setSuccess] = useState<FoodRecord | null>(null);
  const [view, setViewState] = useState<MapView>(focusId ? "me" : (friendView ?? rememberedView));
  const [sheet, setSheet] = useState<FoodView | null>(null);
  const [prompt, setPrompt] = useState<{ monthKey: string; now: number } | null>(null);
  const fitFor = useRef<MapView | null>(null);

  const setView = (v: MapView) => {
    rememberedView = v;
    setSheet(null);
    fitFor.current = v === "me" ? null : v; // 換成朋友時，自動把地圖移到他們的收藏
    setViewState(v);
  };
  useEffect(() => {
    if (focusId) setView("me");
    else if (friendView) setView(friendView);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, friendView]);

  // 選的朋友被移除了 → 回到我的美食
  useEffect(() => {
    if (social.ready && view !== "me" && view !== "all" && !social.friends.some((f) => f.id === view)) setView("me");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [social.ready, social.friends, view]);

  const meId = social.me?.id ?? "me";
  const items: FoodView[] = useMemo(() => {
    if (view === "me") return foods.map((f) => myFoodView(f, meId));
    const list = view === "all" ? social.foods : social.foods.filter((f) => f.ownerId === view);
    return list.map(friendFoodView);
  }, [view, foods, social.foods, meId]);

  // 建立地圖（一次）
  useEffect(() => {
    const el = elRef.current!;
    const foods0 = getState().foods;
    const focus = focusId ? foods0.find((f) => f.id === focusId) : undefined;
    let center = WORLD_VIEW.center;
    let zoom = WORLD_VIEW.zoom;
    if (focus) {
      center = [focus.location.lat, focus.location.lng];
      zoom = 17;
      didAutoFit.current = true;
    } else {
      const saved = loadSavedView();
      if (saved) {
        center = saved.center;
        zoom = saved.zoom;
        didAutoFit.current = true;
      } else if (foods0[0]) {
        center = [foods0[0].location.lat, foods0[0].location.lng];
        zoom = 16;
        didAutoFit.current = true;
      }
    }
    const map = createMap(el, center, zoom);
    map.on("moveend", () => saveView(map));
    map.on("click", () => setSheet(null));
    mapRef.current = map;
    meLayer.current = L.layerGroup().addTo(map);

    if (!focusId) {
      isGeoGranted().then((granted) => granted && locateMe());
    }
    return () => {
      stopLocate.current?.();
      disposeMap(map);
      mapRef.current = null;
      markers.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 本月最愛（我的、朋友的）→ 圖釘加皇冠
  const favKeys = useMemo(() => {
    const cur = monthKeyOf(Date.now());
    const set = new Set<string>();
    for (const v of social.votes) if (v.monthKey === cur) set.add(`${meId}|${v.foodId}`);
    for (const v of social.fvotes) if (v.monthKey === cur) set.add(`${v.ownerId}|${v.foodId}`);
    return set;
  }, [social.votes, social.fvotes, meId]);

  // 同步 pin：名稱或圖片變了就更新，被刪除或換了要看的人就移除
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const live = new Set<string>();
    for (const f of items) {
      const key = `${f.ownerId}|${f.id}`;
      live.add(key);
      const mine = view === "me";
      const owner = mine ? null : personById(f.ownerId, social);
      const badge = owner ? { text: initialOf(owner.name), color: owner.color, photoUrl: owner.isMe ? myPhotoUrl(social.me) : null } : undefined;
      const selected = mine ? f.id === focusId : sheet?.id === f.id && sheet.ownerId === f.ownerId;
      const crown = favKeys.has(key);
      const sig = `${f.name}|${f.imgUrl}|${f.lat}|${f.lng}|${selected}|${badge?.text}|${badge?.color}|${crown}`;
      const hit = markers.current.get(key);
      if (hit && hit.sig === sig) continue;
      const icon = pinIcon(f.name, f.imgUrl, { selected, badge, crown });
      if (hit) {
        hit.marker.setLatLng([f.lat, f.lng]).setIcon(icon);
        hit.sig = sig;
      } else {
        const marker = L.marker([f.lat, f.lng], {
          icon,
          title: f.name,
          alt: owner ? `${owner.name} 的 ${f.name}` : f.name,
          riseOnHover: true,
        }).addTo(map);
        marker.on("click", () => {
          if (mine) go(`/food/${f.id}`);
          else setSheet(f);
        });
        markers.current.set(key, { marker, sig });
      }
    }
    for (const [key, { marker }] of markers.current) {
      if (!live.has(key)) {
        marker.remove();
        markers.current.delete(key);
      }
    }
    // 第一次沒有任何已存視角時，資料載入後自動移到最新一筆
    if (view === "me" && !didAutoFit.current && foods[0]) {
      didAutoFit.current = true;
      map.setView([foods[0].location.lat, foods[0].location.lng], 16);
    }
    // 換成朋友時，把他們的收藏都放進畫面
    if (fitFor.current && fitFor.current === view && items.length) {
      fitFor.current = null;
      const b = L.latLngBounds(items.map((f) => [f.lat, f.lng] as [number, number]));
      map.fitBounds(b, { padding: [70, 70], maxZoom: 16, animate: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, focusId, view, sheet, social.friends, social.me, favKeys]);

  // 聚焦剛新增 / 指定的食物，並顯示「找到新美食」
  useEffect(() => {
    if (!ready) return;
    const map = mapRef.current;
    const f = focusId ? foods.find((x) => x.id === focusId) : undefined;
    if (map && f) map.setView([f.location.lat, f.location.lng], Math.max(map.getZoom(), 17));
    const added = consumeJustAdded();
    if (added) {
      setView("me");
      setSuccess(added);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, ready]);

  function drawMe(fix: Fix, fly: boolean) {
    const map = mapRef.current;
    const layer = meLayer.current;
    if (!map || !layer) return;
    layer.clearLayers();
    L.circle([fix.lat, fix.lng], {
      radius: fix.accuracy,
      color: "#1A6079",
      weight: 1,
      fillColor: "#1A6079",
      fillOpacity: 0.12,
      interactive: false,
    }).addTo(layer);
    L.marker([fix.lat, fix.lng], { icon: meIcon(), interactive: false, keyboard: false }).addTo(layer);
    if (fly) map.setView([fix.lat, fix.lng], Math.max(map.getZoom(), 16));
  }

  function locateMe() {
    stopLocate.current?.();
    setLocating(true);
    stopLocate.current = locate(
      {
        onFix: (fix, final) => {
          drawMe(fix, final);
          if (final) setLocating(false);
        },
        onError: (e) => {
          setLocating(false);
          toast(e.message, "error", 5200);
        },
      },
      { maxMs: 10000 },
    );
  }

  // 月底「本月最愛」卡片：每月最後 3 天、還沒選、這個月有收藏，每天最多跳一次
  useEffect(() => {
    if (!ready || error || !social.ready || social.error || !social.me || focusId || suppressPrompt) return;
    let alive = true;
    effectiveNow().then((now) => {
      if (!alive) return;
      const key = monthKeyOf(now);
      const count = candidatesOf(key).length;
      const ok = previewPrompt ? count > 0 : shouldPrompt({ now, hasVote: !!myVote(key), candidateCount: count, lastShownDay: readPromptDay() });
      if (!ok) {
        if (previewPrompt) toast("這個月還沒有收藏，沒有可以選的美食", "info");
        return;
      }
      if (!previewPrompt) writePromptDay(dayKeyOf(now));
      setPrompt({ monthKey: key, now });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, error, social.ready, social.error, !!social.me, focusId, suppressPrompt, previewPrompt]);

  const me = social.me ? personById(social.me.id, social) : null;
  const viewedFriend = view !== "me" && view !== "all" ? social.friends.find((f) => f.id === view) : undefined;

  return (
    <section class="screen map-screen" data-testid="screen-map" data-view={view}>
      <div class="map-canvas" ref={elRef} data-testid="map-canvas" />
      <header class="topbar floating">
        <div class="chip" data-testid="food-count">
          <IconFork width={16} height={16} />
          <span>{view === "me" ? `${foods.length} 道美食` : `${items.length} 道`}</span>
        </div>
        {social.ready && !social.error ? <FriendPicker view={view} onChange={setView} /> : <h1 class="brand-title">Yum Catch</h1>}
        <button class="avatar-btn" onClick={() => go("/me")} aria-label="我的檔案" data-testid="me-btn">
          {me ? <Avatar person={me} size={44} /> : <span class="avatar" style={{ width: "44px", height: "44px", background: "#1a6079" }} />}
        </button>
      </header>

      <button class={`round-btn map-locate ${locating ? "busy" : ""}`} aria-label="定位到我的位置" onClick={locateMe} data-testid="locate-btn">
        <IconLocate width={22} height={22} />
      </button>

      {error && (
        <div class="floating-banner">
          <Banner kind="error">{error}</Banner>
        </div>
      )}

      {view !== "me" && items.length === 0 && social.ready && (
        <div class="floating-banner" data-testid="friend-view-empty">
          <Banner kind="info">
            {viewedFriend?.source === "invite"
              ? `要等接上伺服器，才看得到 ${viewedFriend.name} 的收藏（目前是示範版）。`
              : view === "all"
                ? "還沒有朋友的收藏。到「加朋友」邀請朋友吧！"
                : `${viewLabel(view, social)} 還沒有收藏。`}
          </Banner>
        </div>
      )}

      {view === "me" && ready && !error && foods.length === 0 && (
        <div class="map-empty">
          <EmptyState
            title="還沒有收藏任何食物"
            body="點下方的相機，拍下第一道美食，它就會出現在你所在的位置。"
            action={{ label: "拍下第一道美食", onClick: () => go("/add") }}
          />
        </div>
      )}

      {sheet && <FoodSheet key={`${sheet.ownerId}|${sheet.id}`} food={sheet} onClose={() => setSheet(null)} />}

      {prompt && !success && <MonthlyPrompt monthKey={prompt.monthKey} now={prompt.now} onClose={() => setPrompt(null)} />}

      {success && (
        <div class="overlay" role="dialog" aria-modal="true" aria-label="找到新美食" data-testid="success-modal">
          <div class="modal-card found">
            <Sticker src={cutoutUrl(success)} alt={success.name} class="found-sticker" />
            <p class="found-kicker">找到新美食！</p>
            <h2 class="found-name" data-testid="success-name">
              {success.name}
            </h2>
            <p class="found-meta">{categoryLabel(success.category)}・已收藏在此位置</p>
            <button
              class="btn primary block"
              onClick={() => {
                const id = success.id;
                setSuccess(null);
                go(`/food/${id}`);
              }}
              data-testid="success-detail"
            >
              查看詳情
            </button>
            <button class="btn link block" onClick={() => setSuccess(null)} data-testid="success-close">
              關閉
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

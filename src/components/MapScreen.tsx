import L from "leaflet";
import { useEffect, useRef, useState } from "preact/hooks";
import { isGeoGranted, locate, type Fix } from "../geo";
import { go } from "../router";
import { consumeJustAdded, cutoutUrl, getState, useFoods } from "../store";
import { categoryLabel, type FoodRecord } from "../types";
import { toast } from "../ui";
import { EmptyState, Banner, Sticker } from "./common";
import { IconFork, IconLocate } from "./icons";
import { WORLD_VIEW, createMap, disposeMap, loadSavedView, meIcon, pinIcon, saveView } from "./leafletKit";

interface Props {
  focusId?: string;
}

export function MapScreen({ focusId }: Props) {
  const { foods, ready, error } = useFoods();
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markers = useRef(new Map<string, { marker: L.Marker; sig: string }>());
  const meLayer = useRef<L.LayerGroup | null>(null);
  const stopLocate = useRef<(() => void) | null>(null);
  const didAutoFit = useRef(false);
  const [locating, setLocating] = useState(false);
  const [success, setSuccess] = useState<FoodRecord | null>(null);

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

  // 同步 pin：名稱或圖片變了就更新，被刪除就移除
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const live = new Set<string>();
    for (const f of foods) {
      live.add(f.id);
      const url = cutoutUrl(f);
      const sig = `${f.name}|${url}|${f.location.lat}|${f.location.lng}|${f.id === focusId}`;
      const hit = markers.current.get(f.id);
      if (hit && hit.sig === sig) continue;
      const icon = pinIcon(f.name, url, { selected: f.id === focusId });
      if (hit) {
        hit.marker.setLatLng([f.location.lat, f.location.lng]).setIcon(icon);
        hit.sig = sig;
      } else {
        const marker = L.marker([f.location.lat, f.location.lng], {
          icon,
          title: f.name,
          alt: f.name,
          riseOnHover: true,
        }).addTo(map);
        marker.on("click", () => go(`/food/${f.id}`));
        markers.current.set(f.id, { marker, sig });
      }
    }
    for (const [id, { marker }] of markers.current) {
      if (!live.has(id)) {
        marker.remove();
        markers.current.delete(id);
      }
    }
    // 第一次沒有任何已存視角時，資料載入後自動移到最新一筆
    if (!didAutoFit.current && foods[0]) {
      didAutoFit.current = true;
      map.setView([foods[0].location.lat, foods[0].location.lng], 16);
    }
  }, [foods, focusId]);

  // 聚焦剛新增 / 指定的食物，並顯示「找到新美食」
  useEffect(() => {
    if (!ready) return;
    const map = mapRef.current;
    const f = focusId ? foods.find((x) => x.id === focusId) : undefined;
    if (map && f) map.setView([f.location.lat, f.location.lng], Math.max(map.getZoom(), 17));
    const added = consumeJustAdded();
    if (added) setSuccess(added);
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

  return (
    <section class="screen map-screen" data-testid="screen-map">
      <div class="map-canvas" ref={elRef} data-testid="map-canvas" />
      <header class="topbar floating">
        <div class="chip" data-testid="food-count">
          <IconFork width={16} height={16} />
          <span>{foods.length} 道美食</span>
        </div>
        <h1>美食圖鑑</h1>
        <button
          class={`round-btn ${locating ? "busy" : ""}`}
          aria-label="定位到我的位置"
          onClick={locateMe}
          data-testid="locate-btn"
        >
          <IconLocate width={22} height={22} />
        </button>
      </header>

      {error && (
        <div class="floating-banner">
          <Banner kind="error">{error}</Banner>
        </div>
      )}

      {ready && !error && foods.length === 0 && (
        <div class="map-empty">
          <EmptyState
            title="還沒有收藏任何食物"
            body="點下方的相機，拍下第一道美食，它就會出現在你所在的位置。"
            action={{ label: "拍下第一道美食", onClick: () => go("/add") }}
          />
        </div>
      )}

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

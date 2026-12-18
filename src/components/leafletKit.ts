import L from "leaflet";

/**
 * 地圖底圖：OpenStreetMap 官方圖磚（使用者已同意向其請求圖磚）。
 * 注意事項（OSM 圖磚使用政策）：
 *  - 必須顯示「© OpenStreetMap contributors」；
 *  - 瀏覽器需送出正常的 Referer（本專案不設定 no-referrer）；
 *  - 不得大量下載或離線快取圖磚（Service Worker 因此完全不攔截跨網域請求）。
 */
export const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';

export const WORLD_VIEW: { center: [number, number]; zoom: number } = { center: [20, 0], zoom: 2 };

export function createMap(
  el: HTMLElement,
  center: [number, number],
  zoom: number,
  extra: L.MapOptions = {},
): L.Map {
  const map = L.map(el, { zoomControl: false, ...extra }).setView(center, zoom);
  L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
  // 容器大小在掛載後才確定，補一次校正避免出現灰塊
  setTimeout(() => map.invalidateSize(), 0);
  return map;
}

/**
 * 安全地卸載地圖。
 * Leaflet 1.9.4 的縮放動畫結束回呼（約 250ms 後的計時器）在 map.remove() 之後仍會執行，
 * 讀到已被刪除的 pane 而丟出 "_leaflet_pos" 例外（快速切換畫面時會發生）。
 * 先停掉進行中的動畫、並把「正在縮放」旗標清掉，回呼一開頭就會直接返回。
 */
export function disposeMap(map: L.Map) {
  map.stop();
  (map as unknown as { _animatingZoom?: boolean })._animatingZoom = false;
  map.remove();
}

export function pinIcon(
  name: string,
  imgUrl: string,
  opts: { selected?: boolean; compact?: boolean; badge?: { text: string; color: string; photoUrl?: string | null }; crown?: boolean } = {},
): L.DivIcon {
  const root = document.createElement("div");
  root.className = `pin${opts.selected ? " selected" : ""}${opts.compact ? " compact" : ""}${opts.badge ? " friend" : ""}${opts.crown ? " crowned" : ""}`;
  const img = document.createElement("img");
  img.src = imgUrl;
  img.alt = "";
  img.draggable = false;
  root.appendChild(img);
  if (opts.crown) {
    // 本月最愛：左上角小皇冠
    const c = document.createElement("span");
    c.className = "pin-crown";
    c.title = "本月最愛";
    root.appendChild(c);
  }
  if (opts.badge) {
    // 朋友的收藏：右上角小頭像，看得出是誰的
    const b = document.createElement("span");
    b.className = "pin-badge";
    b.style.background = /^#[0-9a-f]{6}$/i.test(opts.badge.color) ? opts.badge.color : "#7a6f66";
    if (opts.badge.photoUrl) {
      const bi = document.createElement("img");
      bi.src = opts.badge.photoUrl;
      bi.alt = "";
      b.appendChild(bi);
    } else {
      b.textContent = opts.badge.text; // textContent：不會被當成 HTML
    }
    root.appendChild(b);
  }
  if (!opts.compact) {
    const label = document.createElement("span");
    label.className = "pin-name";
    label.textContent = name; // textContent：不會被當成 HTML
    root.appendChild(label);
  }
  return L.divIcon({
    className: "food-pin",
    html: root,
    iconSize: [88, opts.compact ? 64 : 92],
    iconAnchor: [44, 60],
  });
}

export function meIcon(): L.DivIcon {
  return L.divIcon({
    className: "me-pin",
    html: '<div class="me-dot" data-testid="me-dot"></div>',
    iconSize: [20, 20],
    iconAnchor: [10, 10],
  });
}

const VIEW_KEY = "food-dex:view";
export function loadSavedView(): { center: [number, number]; zoom: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? "null");
    if (v && Number.isFinite(v.lat) && Number.isFinite(v.lng) && Number.isFinite(v.zoom)) {
      return { center: [v.lat, v.lng], zoom: v.zoom };
    }
  } catch {
    /* ignore */
  }
  return null;
}
export function saveView(map: L.Map) {
  try {
    const c = map.getCenter();
    localStorage.setItem(VIEW_KEY, JSON.stringify({ lat: c.lat, lng: c.lng, zoom: map.getZoom() }));
  } catch {
    /* ignore */
  }
}

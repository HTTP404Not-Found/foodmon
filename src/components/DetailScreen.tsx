import L from "leaflet";
import { useEffect, useRef, useState } from "preact/hooks";
import { go } from "../router";
import { cutoutUrl, removeFood, replaceCutout, updateFood, useFoods, ValidationError } from "../store";
import { CATEGORIES, NAME_MAX, NOTE_MAX, TAG_PRESETS, TASTE, categoryLabel, type FoodRecord, type Taste } from "../types";
import { formatCoord, formatDate, toast } from "../ui";
import { TasteChips } from "./album";
import { ConfirmDialog, EmptyState, Sticker } from "./common";
import { IconBack, IconBrush, IconCrown, IconMap, IconPin, IconRefresh, IconTrash } from "./icons";
import { monthKeyOf, monthLabel } from "../social/month";
import { CommentThread } from "./social/parts";
import { DecorLayer } from "./social/DecorLayer";
import { useSocial } from "../social/store";
import { foodSurface } from "../social/types";
import { createMap, disposeMap, pinIcon } from "./leafletKit";
import { ProcessingView } from "./add/ProcessingView";

export interface MiniMapProps {
  lat: number;
  lng: number;
  name: string;
  url: string;
  accuracy?: number | null;
}

/** 詳情頁的小地圖（我的收藏與朋友的收藏共用）；不能拖曳縮放，只顯示位置 */
export function MiniMapAt({ lat, lng, name, url, accuracy }: MiniMapProps) {
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    const map = createMap(elRef.current!, [lat, lng], 16, {
      dragging: false,
      touchZoom: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
    });
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    return () => {
      disposeMap(map);
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const ll: L.LatLngExpression = [lat, lng];
    if (accuracy != null) {
      L.circle(ll, {
        radius: accuracy,
        color: "#1A6079",
        weight: 1,
        fillOpacity: 0.1,
        interactive: false,
      }).addTo(layer);
    }
    L.marker(ll, { icon: pinIcon(name, url, { compact: true }), interactive: false, keyboard: false }).addTo(layer);
    map.setView(ll, 16);
  }, [lat, lng, name, url, accuracy]);

  return <div class="mini-map" ref={elRef} data-testid="mini-map" />;
}

function MiniMap({ food }: { food: FoodRecord }) {
  const loc = food.location;
  return <MiniMapAt lat={loc.lat} lng={loc.lng} name={food.name} url={cutoutUrl(food)} accuracy={loc.source === "gps" ? loc.accuracy : null} />;
}

export function DetailScreen({ id }: { id: string }) {
  const { foods, ready } = useFoods();
  const food = foods.find((f) => f.id === id);

  const [name, setName] = useState("");
  const [nameErr, setNameErr] = useState("");
  const [note, setNote] = useState("");
  const [customTag, setCustomTag] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const [reproc, setReproc] = useState(false);
  const [doodling, setDoodling] = useState(false);
  const social = useSocial();

  useEffect(() => {
    if (food) {
      setName(food.name);
      setNote(food.note);
    }
  }, [food?.id, food?.name, food?.note]);

  if (!ready) {
    return (
      <section class="screen detail-screen" data-testid="screen-detail">
        <p class="loading">載入中…</p>
      </section>
    );
  }
  if (!food) {
    return (
      <section class="screen detail-screen" data-testid="screen-detail-missing">
        <header class="topbar">
          <button class="round-btn" onClick={() => go("/collection")} aria-label="返回圖鑑">
            <IconBack />
          </button>
          <h1>找不到這道美食</h1>
          <span />
        </header>
        <EmptyState
          title="這筆資料不存在"
          body="它可能已被刪除。回到圖鑑看看其他收藏吧。"
          action={{ label: "回到圖鑑", onClick: () => go("/collection") }}
        />
      </section>
    );
  }

  const f = food;
  const url = cutoutUrl(f);

  async function commitName() {
    if (name === f.name) return;
    try {
      await updateFood(f.id, { name });
      setNameErr("");
      toast("已更新名稱", "ok");
    } catch (e) {
      setNameErr(e instanceof ValidationError ? e.message : `無法儲存：${(e as Error).message}`);
      setName(f.name);
    }
  }
  async function commitNote() {
    if (note.trim() === f.note) return;
    try {
      await updateFood(f.id, { note });
      toast("已儲存備註", "ok");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  async function setCategory(c: string) {
    try {
      await updateFood(f.id, { category: c });
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  async function setTaste(t: Taste | null) {
    try {
      await updateFood(f.id, { taste: t });
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  async function toggleTag(t: string) {
    const tags = f.tags.includes(t) ? f.tags.filter((x) => x !== t) : [...f.tags, t];
    try {
      await updateFood(f.id, { tags });
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  async function addCustomTag() {
    const t = customTag.trim();
    setCustomTag("");
    if (t && !f.tags.includes(t)) await toggleTag(t);
  }
  async function doDelete() {
    try {
      await removeFood(f.id);
      toast("已刪除", "ok");
      go("/collection", true);
    } catch (e) {
      setConfirmDel(false);
      toast(`刪除失敗：${(e as Error).message}`, "error");
    }
  }

  if (reproc) {
    return (
      <ProcessingView
        source={f.original}
        cancelLabel="返回"
        onCancel={() => setReproc(false)}
        onDone={async (r) => {
          try {
            await replaceCutout(f.id, r.blob, { w: r.w, h: r.h });
            toast("已重新去背", "ok");
          } catch (e) {
            toast(`儲存失敗：${(e as Error).message}`, "error");
          }
          setReproc(false);
        }}
      />
    );
  }

  const loc = f.location;
  return (
    <section class="screen detail-screen" data-testid="screen-detail" data-id={f.id}>
      <header class="topbar">
        <button class="round-btn" onClick={() => history.length > 1 ? history.back() : go("/collection")} aria-label="返回" data-testid="detail-back">
          <IconBack />
        </button>
        <h1>美食詳情</h1>
        <span />
      </header>

      <div class="scroll">
        {social.votes
          .filter((v) => v.foodId === f.id)
          .map((v) => (
            <button key={v.monthKey} class="fav-chip" onClick={() => go(`/monthly/${v.monthKey}`)} data-testid="food-fav-chip">
              <IconCrown width={15} height={15} /> {v.monthKey === monthKeyOf(Date.now()) ? "本月最愛" : `${monthLabel(v.monthKey)}最愛`}
            </button>
          ))}
        <div class={`detail-stage ${doodling ? "doodling" : ""}`}>
          <Sticker src={url} alt={f.name} class="big" />
          {social.me && <DecorLayer surface={foodSurface(social.me.id, f.id)} ownerId={social.me.id} editing={doodling} onDone={() => setDoodling(false)} testid="food-decor" />}
          {social.me && !doodling && (
            <button class="stage-doodle" onClick={() => setDoodling(true)} data-testid="food-doodle">
              <IconBrush width={16} height={16} /> 塗鴉
            </button>
          )}
        </div>

        <label class="field name-field">
          <span class="label">名稱</span>
          <input
            type="text"
            value={name}
            maxLength={NAME_MAX}
            onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)}
            onBlur={commitName}
            onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
            data-testid="detail-name"
            aria-invalid={!!nameErr}
          />
          {nameErr && (
            <span class="field-error" data-testid="detail-name-error">
              {nameErr}
            </span>
          )}
        </label>

        <div class="field">
          <span class="label">類別：{categoryLabel(f.category)}</span>
          <div class="chips">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                class={`chip-btn ${f.category === c.id ? "on" : ""}`}
                aria-pressed={f.category === c.id}
                onClick={() => setCategory(c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        <div class="field">
          <span class="label" data-testid="taste-label">
            好不好吃：{f.taste ? TASTE[f.taste].label : "尚未評價"}
          </span>
          <TasteChips value={f.taste} onChange={setTaste} />
          <p class="meta">星星會顯示在圖鑑相簿；再點一次可取消評價。</p>
        </div>

        <div class="field">
          <span class="label">口味標籤</span>
          <div class="chips">
            {TAG_PRESETS.map((t) => (
              <button
                key={t}
                class={`chip-btn ${f.tags.includes(t) ? "on" : ""}`}
                aria-pressed={f.tags.includes(t)}
                onClick={() => toggleTag(t)}
              >
                {t}
              </button>
            ))}
            {f.tags
              .filter((t) => !(TAG_PRESETS as readonly string[]).includes(t))
              .map((t) => (
                <button key={t} class="chip-btn on" onClick={() => toggleTag(t)} aria-label={`移除標籤 ${t}`}>
                  {t} ×
                </button>
              ))}
          </div>
          <div class="inline-add">
            <input
              type="text"
              value={customTag}
              maxLength={12}
              placeholder="自訂標籤"
              onInput={(e) => setCustomTag((e.currentTarget as HTMLInputElement).value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addCustomTag())}
              aria-label="自訂標籤"
            />
          </div>
        </div>

        <label class="field">
          <span class="label">備註</span>
          <textarea
            rows={3}
            maxLength={NOTE_MAX}
            value={note}
            onInput={(e) => setNote((e.currentTarget as HTMLTextAreaElement).value)}
            onBlur={commitNote}
            data-testid="detail-note"
          />
        </label>

        <div class="field">
          <span class="label">
            <IconPin width={16} height={16} /> 收藏位置
          </span>
          <MiniMap food={f} />
          <p class="meta" data-testid="detail-loc">
            {formatCoord(loc.lat, loc.lng)}
            {loc.source === "gps" && loc.accuracy != null ? `（GPS，精度約 ±${Math.round(loc.accuracy)} 公尺）` : "（手動選點）"}
          </p>
          <p class="meta">收藏於 {formatDate(f.createdAt)}</p>
        </div>

        {social.me && (
          <div class="field">
            <CommentThread ownerId={social.me.id} foodId={f.id} />
          </div>
        )}

        <div class="detail-actions">
          <button class="btn ghost" onClick={() => go(`/map?focus=${f.id}`)} data-testid="detail-on-map">
            <IconMap width={18} height={18} /> 在地圖查看
          </button>
          <button class="btn ghost" onClick={() => setReproc(true)} data-testid="detail-reprocess">
            <IconRefresh width={18} height={18} /> 重新去背
          </button>
          <button class="btn danger-ghost" onClick={() => setConfirmDel(true)} data-testid="detail-delete">
            <IconTrash width={18} height={18} /> 刪除
          </button>
        </div>
      </div>

      {confirmDel && (
        <ConfirmDialog
          title={`刪除「${f.name}」？`}
          body="圖片、名稱與位置都會一併刪除，無法復原。"
          confirmLabel="刪除"
          danger
          onCancel={() => setConfirmDel(false)}
          onConfirm={doDelete}
        />
      )}
    </section>
  );
}

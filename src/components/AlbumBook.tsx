import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { byOldest, type FoodView } from "../social/views";
import { albumSurface } from "../social/types";
import { TASTE, categoryLabel } from "../types";
import { CategoryGlyph, Stars } from "./album";
import { Sticker } from "./common";
import { IconBack, IconBrush, IconChat, IconCrown } from "./icons";
import { DecorLayer } from "./social/DecorLayer";

/** 每頁 2 欄 × 3 列 */
export const PER_PAGE = 6;

/** diary＝手帳（依收藏時間由舊到新，塗鴉固定在頁上）；new＝最新在前；name＝名稱 */
export type AlbumSort = "diary" | "new" | "name";
type Flip = "none" | "next" | "prev";

// 從詳情頁返回時回到同一頁、同一種排序（每本圖鑑各自記住；只存在記憶體）
const remembered = new Map<string, { page: number; sort: AlbumSort }>();

interface Props {
  /** 這本圖鑑是誰的（塗鴉頁的擁有者） */
  ownerId: string;
  items: FoodView[];
  onOpen(item: FoodView): void;
  commentCounts?: Map<string, number>;
  /** 我可以在這本圖鑑上塗鴉嗎（自己或朋友） */
  canDecorate: boolean;
  /** 本月最愛的收藏 id（格子左上角顯示皇冠） */
  favoriteId?: string | null;
}

/**
 * 筆記本風格的圖鑑相簿（我的圖鑑、朋友的圖鑑共用）。
 * 「手帳」排序下每一頁都有一層塗鴉／貼圖；頁碼依收藏時間由舊到新，所以新增收藏不會讓塗鴉對錯格子。
 */
export function AlbumBook({ ownerId, items, onOpen, commentCounts, canDecorate, favoriteId }: Props) {
  const mem = remembered.get(ownerId) ?? { page: 0, sort: "diary" as AlbumSort };
  const [sort, setSortState] = useState<AlbumSort>(mem.sort);
  const [page, setPageState] = useState(mem.page);
  const [flip, setFlip] = useState<Flip>("none");
  const [editing, setEditing] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);

  const list = useMemo(() => {
    const copy = [...items];
    if (sort === "diary") copy.sort(byOldest);
    else if (sort === "new") copy.sort((a, b) => b.createdAt - a.createdAt);
    else copy.sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
    return copy;
  }, [items, sort]);

  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  const cur = Math.min(page, pages - 1); // 刪除後頁數變少時自動回到最後一頁
  useEffect(() => {
    remembered.set(ownerId, { page: cur, sort });
  }, [cur, sort, ownerId]);

  const goPage = (n: number) => {
    const next = Math.max(0, Math.min(pages - 1, n));
    if (next === cur) return;
    setFlip(next > cur ? "next" : "prev");
    setPageState(next);
  };
  const setSort = (s: AlbumSort) => {
    setSortState(s);
    setFlip("none");
    setPageState(0);
    setEditing(false);
  };
  function startEdit() {
    if (sort !== "diary") {
      setSortState("diary");
      setPageState(0);
      setFlip("none");
    }
    setEditing(true);
    setTimeout(() => pageRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }), 30);
  }

  // 左右滑動翻頁（手指或滑鼠拖曳）；滑動後吃掉那一次點擊，避免誤開詳情。塗鴉時停用
  const drag = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const onPointerDown = (e: PointerEvent) => {
    if (editing) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || editing) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      swiped.current = true;
      setTimeout(() => (swiped.current = false), 0);
      goPage(cur + (dx < 0 ? 1 : -1));
    }
  };

  const slice = list.slice(cur * PER_PAGE, cur * PER_PAGE + PER_PAGE);
  const slots: (FoodView | null)[] = Array.from({ length: PER_PAGE }, (_, i) => slice[i] ?? null);

  return (
    <>
      <div class="sortbar" role="group" aria-label="排序">
        <button class={sort === "diary" ? "on" : ""} onClick={() => setSort("diary")} data-testid="sort-diary" aria-pressed={sort === "diary"}>
          手帳
        </button>
        <button class={sort === "new" ? "on" : ""} onClick={() => setSort("new")} data-testid="sort-new" aria-pressed={sort === "new"}>
          最新
        </button>
        <button class={sort === "name" ? "on" : ""} onClick={() => setSort("name")} data-testid="sort-name" aria-pressed={sort === "name"}>
          名稱
        </button>
        {canDecorate && (
          <button class={`doodle-btn ${editing ? "on" : ""}`} onClick={() => (editing ? setEditing(false) : startEdit())} data-testid="album-doodle" aria-pressed={editing}>
            <IconBrush width={16} height={16} /> {editing ? "塗鴉中" : "塗鴉"}
          </button>
        )}
      </div>

      <div class={`album ${editing ? "editing" : ""}`} data-testid="album" data-sort={sort}>
        <div class="album-book">
          <div class="album-rings" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} class="album-ring" />
            ))}
          </div>
          <div
            ref={pageRef}
            class="album-page"
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onPointerCancel={() => (drag.current = null)}
            onClickCapture={(e) => {
              if (swiped.current) {
                e.preventDefault();
                e.stopPropagation();
              }
            }}
          >
            <ul key={`${sort}-${cur}`} class={`album-grid ${flip === "none" ? "" : `flip-${flip}`}`} data-testid="wall">
              {slots.map((f, i) =>
                f ? (
                  <li key={f.id} class="album-cell">
                    <button
                      class="wall-item"
                      onClick={() => onOpen(f)}
                      data-testid="wall-item"
                      data-id={f.id}
                      data-cat={f.category}
                      aria-label={`${f.name}${favoriteId === f.id ? "（本月最愛）" : ""}，${categoryLabel(f.category)}，${f.taste ? TASTE[f.taste].label : "尚未評價"}${commentCounts?.get(f.id) ? `，${commentCounts.get(f.id)} 則留言` : ""}`}
                    >
                      <div class="wall-art">
                        <Sticker src={f.imgUrl} alt="" class="fill" />
                      </div>
                      <Stars taste={f.taste} />
                      <span class="ribbon" data-cat={f.category} data-testid="wall-ribbon" title={f.name}>
                        <CategoryGlyph cat={f.category} />
                        <span class="ribbon-name" data-testid="wall-name">
                          {f.name}
                        </span>
                      </span>
                    </button>
                    {favoriteId === f.id && (
                      <span class="cell-crown" data-testid="cell-crown" title="本月最愛" aria-hidden="true">
                        <IconCrown width={14} height={14} />
                      </span>
                    )}
                    {!!commentCounts?.get(f.id) && (
                      <span class="cell-comments" data-testid="cell-comments" aria-hidden="true">
                        <IconChat width={13} height={13} />
                        {commentCounts.get(f.id)}
                      </span>
                    )}
                  </li>
                ) : (
                  // 空位只佔版面（讓每頁高度一致、翻頁時按鈕不跳動），不顯示任何東西
                  <li key={`e${i}`} class="album-cell empty" aria-hidden="true" />
                ),
              )}
            </ul>
            {sort === "diary" && <DecorLayer key={cur} surface={albumSurface(ownerId, cur)} ownerId={ownerId} editing={editing} onDone={() => setEditing(false)} testid="album-decor" />}
          </div>
        </div>

        <nav class="album-pager" aria-label="翻頁">
          <button class="pager-btn" onClick={() => goPage(cur - 1)} disabled={cur === 0} aria-label="上一頁" data-testid="album-prev">
            <IconBack />
          </button>
          <span class="pager-text" aria-live="polite" data-testid="album-page-indicator" data-page={cur + 1} data-pages={pages}>
            第 {cur + 1}／{pages} 頁
          </span>
          <button class="pager-btn next" onClick={() => goPage(cur + 1)} disabled={cur >= pages - 1} aria-label="下一頁" data-testid="album-next">
            <IconBack />
          </button>
        </nav>
        <p class="album-legend" data-testid="album-legend">
          {TASTE.good.label}＝{TASTE.good.stars} 星、{TASTE.bad.label}＝{TASTE.bad.stars} 星；全灰＝尚未評價（詳情頁設定）
          {sort !== "diary" && <span class="legend-sub">塗鴉與貼圖只在「手帳」排序顯示。</span>}
        </p>
      </div>
    </>
  );
}

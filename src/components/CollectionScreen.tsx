import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { go } from "../router";
import { cutoutUrl, useFoods } from "../store";
import { TASTE, categoryLabel, type FoodRecord } from "../types";
import { CategoryGlyph, Stars } from "./album";
import { Banner, EmptyState, Sticker } from "./common";
import { IconBack } from "./icons";

/** 每頁 2 欄 × 3 列 */
export const PER_PAGE = 6;

type Sort = "new" | "name";
type Flip = "none" | "next" | "prev";

// 從詳情頁返回時回到同一頁、同一種排序（只存在記憶體，重新整理後回到第一頁）
let rememberedPage = 0;
let rememberedSort: Sort = "new";

export function CollectionScreen() {
  const { foods, ready, error } = useFoods();
  const [sort, setSortState] = useState<Sort>(rememberedSort);
  const [page, setPageState] = useState(rememberedPage);
  const [flip, setFlip] = useState<Flip>("none");

  const list = useMemo(() => {
    const copy = [...foods];
    if (sort === "name") copy.sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
    return copy;
  }, [foods, sort]);

  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  const cur = Math.min(page, pages - 1); // 刪除後頁數變少時自動回到最後一頁
  useEffect(() => {
    rememberedPage = cur;
    rememberedSort = sort;
  }, [cur, sort]);

  const goPage = (n: number) => {
    const next = Math.max(0, Math.min(pages - 1, n));
    if (next === cur) return;
    setFlip(next > cur ? "next" : "prev");
    setPageState(next);
  };
  const setSort = (s: Sort) => {
    setSortState(s);
    setFlip("none");
    setPageState(0);
  };

  // 左右滑動翻頁（手指或滑鼠拖曳）；滑動後吃掉那一次點擊，避免誤開詳情
  const drag = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      swiped.current = true;
      setTimeout(() => (swiped.current = false), 0);
      goPage(cur + (dx < 0 ? 1 : -1));
    }
  };

  const slice = list.slice(cur * PER_PAGE, cur * PER_PAGE + PER_PAGE);
  const slots: (FoodRecord | null)[] = Array.from({ length: PER_PAGE }, (_, i) => slice[i] ?? null);

  return (
    <section class="screen collection-screen" data-testid="screen-collection">
      <header class="topbar">
        <h1>美食圖鑑</h1>
        <span class="count" data-testid="wall-count">
          {foods.length} 道
        </span>
      </header>

      {error && <Banner kind="error">{error}</Banner>}

      {!ready && <p class="loading">載入中…</p>}

      {ready && foods.length === 0 && !error && (
        <EmptyState
          title="圖鑑還是空的"
          body="拍下遇到的美食，它會自動去背、貼到這本圖鑑上。"
          action={{ label: "新增第一道美食", onClick: () => go("/add") }}
        />
      )}

      {foods.length > 0 && (
        <>
          <div class="sortbar" role="group" aria-label="排序">
            <button class={sort === "new" ? "on" : ""} onClick={() => setSort("new")} data-testid="sort-new">
              最新
            </button>
            <button class={sort === "name" ? "on" : ""} onClick={() => setSort("name")} data-testid="sort-name">
              名稱
            </button>
          </div>

          <div class="album" data-testid="album">
            <div class="album-book">
              <div class="album-rings" aria-hidden="true">
                {[0, 1, 2, 3, 4].map((i) => (
                  <span key={i} class="album-ring" />
                ))}
              </div>
              <div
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
                <ul key={cur} class={`album-grid ${flip === "none" ? "" : `flip-${flip}`}`} data-testid="wall">
                  {slots.map((f, i) =>
                    f ? (
                      <li key={f.id} class="album-cell">
                        <button
                          class="wall-item"
                          onClick={() => go(`/food/${f.id}`)}
                          data-testid="wall-item"
                          data-id={f.id}
                          data-cat={f.category}
                          aria-label={`${f.name}，${categoryLabel(f.category)}，${f.taste ? TASTE[f.taste].label : "尚未評價"}`}
                        >
                          <div class="wall-art">
                            <Sticker src={cutoutUrl(f)} alt="" class="fill" />
                          </div>
                          <Stars taste={f.taste} />
                          <span class="ribbon" data-cat={f.category} data-testid="wall-ribbon" title={f.name}>
                            <CategoryGlyph cat={f.category} />
                            <span class="ribbon-name" data-testid="wall-name">
                              {f.name}
                            </span>
                          </span>
                        </button>
                      </li>
                    ) : (
                      // 空位只佔版面（讓每頁高度一致、翻頁時按鈕不跳動），不顯示任何東西
                      <li key={`e${i}`} class="album-cell empty" aria-hidden="true" />
                    ),
                  )}
                </ul>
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
            </p>
          </div>
        </>
      )}
    </section>
  );
}

import { useMemo, useState } from "preact/hooks";
import { go } from "../router";
import { cutoutUrl, useFoods } from "../store";
import { categoryLabel } from "../types";
import { Banner, EmptyState, Sticker } from "./common";

export function CollectionScreen() {
  const { foods, ready, error } = useFoods();
  const [sort, setSort] = useState<"new" | "name">("new");

  const list = useMemo(() => {
    const copy = [...foods];
    if (sort === "name") copy.sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
    return copy;
  }, [foods, sort]);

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
          body="拍下遇到的美食，它會自動去背、貼到這面圖鑑牆上。"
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
          <ul class="wall" data-testid="wall">
            {list.map((f) => (
              <li key={f.id}>
                <button class="wall-item" onClick={() => go(`/food/${f.id}`)} data-testid="wall-item" data-id={f.id}>
                  <div class="wall-art">
                    <Sticker src={cutoutUrl(f)} alt={f.name} />
                  </div>
                  <span class="name-tag" data-testid="wall-name">
                    {f.name}
                  </span>
                  <span class="wall-cat">{categoryLabel(f.category)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

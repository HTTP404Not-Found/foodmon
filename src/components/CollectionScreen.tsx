import { useMemo } from "preact/hooks";
import { go } from "../router";
import { monthKeyOf } from "../social/month";
import { myVote } from "../social/monthly";
import { commentCounts, useSocial } from "../social/store";
import { myFoodView } from "../social/views";
import { useFoods } from "../store";
import { AlbumBook } from "./AlbumBook";
import { Banner, EmptyState } from "./common";
import { IconCrown } from "./icons";

export { PER_PAGE } from "./AlbumBook";

export function CollectionScreen() {
  const { foods, ready, error } = useFoods();
  const social = useSocial();
  const meId = social.me?.id ?? "me";
  const items = useMemo(() => foods.map((f) => myFoodView(f, meId)), [foods, meId]);
  const counts = useMemo(() => commentCounts(meId, social.comments), [meId, social.comments]);
  const fav = myVote(monthKeyOf(Date.now()), social.votes);

  return (
    <section class="screen collection-screen" data-testid="screen-collection">
      <header class="topbar">
        <h1>美食圖鑑</h1>
        <div class="topbar-right">
          {social.ready && !social.error && (
            <button class={`monthly-btn ${fav ? "" : "todo"}`} onClick={() => go("/monthly")} data-testid="open-monthly">
              <IconCrown width={16} height={16} /> {fav ? "本月最愛" : "本月票選"}
            </button>
          )}
          <span class="count" data-testid="wall-count">
            {foods.length} 道
          </span>
        </div>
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
        <AlbumBook ownerId={meId} items={items} onOpen={(f) => go(`/food/${f.id}`)} commentCounts={counts} canDecorate={!!social.me} favoriteId={fav?.foodId ?? null} />
      )}
    </section>
  );
}

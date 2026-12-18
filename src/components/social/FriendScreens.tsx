import { useMemo, useState } from "preact/hooks";
import { go } from "../../router";
import { canDecorate } from "../../social/rules";
import { commentCounts, personById, useSocial, viewer } from "../../social/store";
import { foodSurface } from "../../social/types";
import { byOldest, friendFoodView } from "../../social/views";
import { TASTE, categoryLabel } from "../../types";
import { formatDate } from "../../ui";
import { AlbumBook } from "../AlbumBook";
import { CategoryGlyph, Stars } from "../album";
import { EmptyState, Sticker } from "../common";
import { MiniMapAt } from "../DetailScreen";
import { IconBack, IconBrush, IconCrown, IconMap, IconPin } from "../icons";
import { monthKeyOf, monthLabel } from "../../social/month";
import { friendVoteOf } from "../../social/monthly";
import { DecorLayer } from "./DecorLayer";
import { Avatar, CommentThread, DemoBadge } from "./parts";

function back(fallback: string) {
  if (history.length > 1) history.back();
  else go(fallback);
}

/** 朋友的圖鑑（#/friend/<id>） */
export function FriendScreen({ id }: { id: string }) {
  const s = useSocial();
  const friend = s.friends.find((f) => f.id === id);
  const items = useMemo(() => s.foods.filter((f) => f.ownerId === id).map(friendFoodView), [s.foods, id]);
  const counts = useMemo(() => commentCounts(id, s.comments), [id, s.comments]);
  const favVote = friendVoteOf(id, monthKeyOf(Date.now()), s.fvotes);
  const favFood = favVote ? s.foods.find((f) => f.ownerId === id && f.id === favVote.foodId) : undefined;

  if (!s.ready) return <section class="screen sub-screen"><p class="loading">載入中…</p></section>;
  if (!friend) {
    return (
      <section class="screen sub-screen" data-testid="screen-friend-missing">
        <header class="topbar">
          <button class="round-btn small" onClick={() => go("/friends")} aria-label="返回朋友列表">
            <IconBack />
          </button>
          <h1>找不到這位朋友</h1>
          <span />
        </header>
        <EmptyState title="這位朋友不在你的列表裡" body="可能已經被移除了。" action={{ label: "回到朋友列表", onClick: () => go("/friends") }} />
      </section>
    );
  }
  const p = personById(friend.id, s);
  return (
    <section class="screen collection-screen friend-screen" data-testid="screen-friend" data-id={id}>
      <header class="topbar">
        <button class="round-btn small" onClick={() => back("/map")} aria-label="返回" data-testid="friend-back">
          <IconBack />
        </button>
        <div class="friend-title">
          <Avatar person={p} size={34} />
          <h1 data-testid="friend-name">{friend.name} 的圖鑑</h1>
          {p.isDemo && <DemoBadge />}
        </div>
        <span class="count" data-testid="wall-count">
          {items.length} 道
        </span>
      </header>
      {friend.source === "invite" && items.length === 0 ? (
        <EmptyState
          title={`還看不到 ${friend.name} 的收藏`}
          body="目前是示範版，沒有伺服器幫你們同步資料。接上後端之後，朋友的收藏、留言和塗鴉就會出現在這裡。"
          action={{ label: "回到地圖", onClick: () => go("/map") }}
        />
      ) : items.length === 0 ? (
        <EmptyState title={`${friend.name} 還沒有收藏`} body="等他拍下第一道美食吧！" />
      ) : (
        <>
          <div class="friend-actions">
            {favFood && (
              <button class="fav-chip" onClick={() => go(`/friend/${id}/${favFood.id}`)} data-testid="friend-fav-chip">
                <IconCrown width={15} height={15} /> 本月最愛：{favFood.name}
              </button>
            )}
            <button class="btn ghost small" onClick={() => go(`/map?friend=${id}`)} data-testid="friend-on-map">
              <IconMap width={16} height={16} /> 在地圖上看
            </button>
          </div>
          <AlbumBook ownerId={id} items={items} onOpen={(f) => go(`/friend/${id}/${f.id}`)} commentCounts={counts} canDecorate={canDecorate(viewer(), id)} favoriteId={favFood?.id ?? null} />
        </>
      )}
    </section>
  );
}

/** 朋友的一筆收藏（#/friend/<id>/<foodId>）：大圖＋塗鴉、資訊、位置、留言 */
export function FriendFoodScreen({ ownerId, foodId }: { ownerId: string; foodId: string }) {
  const s = useSocial();
  const [doodling, setDoodling] = useState(false);
  const food = s.foods.find((f) => f.ownerId === ownerId && f.id === foodId);

  if (!s.ready) return <section class="screen sub-screen"><p class="loading">載入中…</p></section>;
  if (!food) {
    return (
      <section class="screen sub-screen" data-testid="screen-friend-food-missing">
        <header class="topbar">
          <button class="round-btn small" onClick={() => back(`/friend/${ownerId}`)} aria-label="返回">
            <IconBack />
          </button>
          <h1>找不到這道美食</h1>
          <span />
        </header>
        <EmptyState title="這筆收藏不存在" body="朋友可能已經刪除，或已不是你的朋友。" action={{ label: "回到地圖", onClick: () => go("/map") }} />
      </section>
    );
  }
  const v = friendFoodView(food);
  const owner = personById(ownerId, s);
  const mine = s.foods.filter((f) => f.ownerId === ownerId).sort(byOldest);
  const idx = mine.findIndex((f) => f.id === foodId);
  const favOf = s.fvotes.filter((x) => x.ownerId === ownerId && x.foodId === foodId);
  return (
    <section class="screen detail-screen" data-testid="screen-friend-food" data-id={foodId}>
      <header class="topbar">
        <button class="round-btn" onClick={() => back(`/friend/${ownerId}`)} aria-label="返回" data-testid="friend-food-back">
          <IconBack />
        </button>
        <button class="owner-chip" onClick={() => go(`/friend/${ownerId}`)} data-testid="friend-food-owner">
          <Avatar person={owner} size={26} />
          <span>{owner.name}</span>
          {owner.isDemo && <DemoBadge />}
        </button>
        <span class="count">{idx >= 0 ? `${idx + 1}/${mine.length}` : ""}</span>
      </header>
      <div class="scroll">
        {favOf.map((x) => (
          <p key={x.id} class="fav-chip static" data-testid="food-fav-chip">
            <IconCrown width={15} height={15} /> {owner.name} 的{x.monthKey === monthKeyOf(Date.now()) ? "本月" : ` ${monthLabel(x.monthKey)}`}最愛
          </p>
        ))}
        <div class={`detail-stage ${doodling ? "doodling" : ""}`}>
          <Sticker src={v.imgUrl} alt={v.name} class="big" />
          <DecorLayer surface={foodSurface(ownerId, foodId)} ownerId={ownerId} editing={doodling} onDone={() => setDoodling(false)} testid="food-decor" />
          {!doodling && canDecorate(viewer(), ownerId) && (
            <button class="stage-doodle" onClick={() => setDoodling(true)} data-testid="food-doodle">
              <IconBrush width={16} height={16} /> 塗鴉
            </button>
          )}
        </div>
        <div class="ff-head">
          <span class="ribbon big" data-cat={v.category}>
            <CategoryGlyph cat={v.category} />
            <span class="ribbon-name" data-testid="friend-food-name">
              {v.name}
            </span>
          </span>
          <Stars taste={v.taste} />
        </div>
        <p class="meta">
          {categoryLabel(v.category)}・{v.taste ? TASTE[v.taste].label : "尚未評價"}
          {v.tags.length > 0 && `・${v.tags.join("、")}`}
        </p>
        {v.note && (
          <p class="ff-note" data-testid="friend-food-note">
            {v.note}
          </p>
        )}
        <div class="field">
          <CommentThread ownerId={ownerId} foodId={foodId} />
        </div>
        <div class="field">
          <span class="label">
            <IconPin width={16} height={16} /> 收藏位置
          </span>
          <MiniMapAt lat={v.lat} lng={v.lng} name={v.name} url={v.imgUrl} />
          <p class="meta">收藏於 {formatDate(v.createdAt)}</p>
        </div>
      </div>
    </section>
  );
}

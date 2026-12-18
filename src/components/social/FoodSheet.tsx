import { go } from "../../router";
import { personById, useSocial } from "../../social/store";
import type { FoodView } from "../../social/views";
import { TASTE, categoryLabel } from "../../types";
import { Stars } from "../album";
import { Sticker } from "../common";
import { IconClose, IconCrown, IconGrid } from "../icons";
import { monthKeyOf } from "../../social/month";
import { Avatar, CommentThread, DemoBadge, timeAgo } from "./parts";

/** 地圖上點朋友的圖釘：底部卡片（收藏＋旁邊的留言） */
export function FoodSheet({ food, onClose }: { food: FoodView; onClose(): void }) {
  const s = useSocial();
  const owner = personById(food.ownerId, s);
  const detail = () => go(`/friend/${food.ownerId}/${food.id}`);
  const isFav = s.fvotes.some((v) => v.ownerId === food.ownerId && v.foodId === food.id && v.monthKey === monthKeyOf(Date.now()));
  return (
    <div class="map-sheet" role="dialog" aria-label={`${owner.name} 的 ${food.name}`} data-testid="food-sheet" data-id={food.id}>
      <div class="sheet-grip" />
      <button class="icon-btn sheet-close" onClick={onClose} aria-label="關閉" data-testid="food-sheet-close">
        <IconClose />
      </button>
      <div class="map-sheet-head">
        <button class="map-sheet-art" onClick={detail} aria-label={`看「${food.name}」詳情`} data-testid="food-sheet-detail">
          <Sticker src={food.imgUrl} alt="" class="fill" />
        </button>
        <div class="map-sheet-info">
          <button class="owner-chip" onClick={() => go(`/friend/${food.ownerId}`)} data-testid="food-sheet-owner">
            <Avatar person={owner} size={22} />
            <span>{owner.name}</span>
            {owner.isDemo && <DemoBadge />}
          </button>
          {isFav && (
            <span class="fav-chip small-chip" data-testid="food-sheet-fav">
              <IconCrown width={13} height={13} /> 本月最愛
            </span>
          )}
          <h2 class="map-sheet-name" data-testid="food-sheet-name">
            {food.name}
          </h2>
          <p class="meta">
            {categoryLabel(food.category)}・{food.taste ? TASTE[food.taste].label : "尚未評價"}・{timeAgo(food.createdAt)}
          </p>
          <Stars taste={food.taste} />
        </div>
      </div>
      <div class="map-sheet-body">
        <CommentThread ownerId={food.ownerId} foodId={food.id} limit={3} onMore={detail} />
      </div>
      <div class="map-sheet-actions">
        <button class="btn ghost small" onClick={detail} data-testid="food-sheet-more">
          看詳情與塗鴉
        </button>
        <button class="btn ghost small" onClick={() => go(`/friend/${food.ownerId}`)} data-testid="food-sheet-album">
          <IconGrid width={16} height={16} /> {owner.name} 的圖鑑
        </button>
      </div>
    </div>
  );
}

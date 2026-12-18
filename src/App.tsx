import { useRef } from "preact/hooks";
import { AddFlow } from "./components/add/AddFlow";
import { CollectionScreen } from "./components/CollectionScreen";
import { Toaster } from "./components/common";
import { DetailScreen } from "./components/DetailScreen";
import { IconCamera, IconGift, IconGrid, IconMap, IconPlus, IconTask } from "./components/icons";
import { MapScreen } from "./components/MapScreen";
import { DemoScreen } from "./components/rewards/DemoScreen";
import { MerchantScreen } from "./components/rewards/MerchantScreen";
import { PointsScreen } from "./components/rewards/PointsScreen";
import { AchievementsScreen, QuestsScreen } from "./components/rewards/QuestsScreen";
import { RewardDetail } from "./components/rewards/RewardDetail";
import { RewardsScreen, WalletScreen } from "./components/rewards/RewardsScreen";
import { VoucherScreen } from "./components/rewards/VoucherScreen";
import { go, useRoute } from "./router";
import { useSnapshot } from "./rewards/useRewards";
import { FriendFoodScreen, FriendScreen } from "./components/social/FriendScreens";
import { FriendsScreen } from "./components/social/FriendsScreen";
import { InviteCard } from "./components/social/InviteCard";
import { ProfileScreen } from "./components/social/ProfileScreen";
import { MonthDetailScreen, MonthlyScreen } from "./components/monthly/MonthlyScreen";

type Tab = "map" | "collection" | "quests" | "rewards";

/** 這些路徑是「分頁根」，會顯示底部導覽列。 */
const TAB_OF: Record<string, Tab> = {
  map: "map",
  collection: "collection",
  quests: "quests",
  achievements: "quests",
  rewards: "rewards",
  wallet: "rewards",
};

export function App() {
  const route = useRoute();
  const root = route.segments[0] ?? "map";
  const sub = route.segments[1];
  const lastRoot = useRef("map");
  if (TAB_OF[root] && !sub) lastRoot.current = root;

  const showNav = !!TAB_OF[root] && !sub;
  const navTab: Tab = TAB_OF[showNav ? root : lastRoot.current] ?? "map";
  const { snap } = useSnapshot();
  const badge = snap?.claimableCount ?? 0;

  const closeAdd = () => go(`/${lastRoot.current}`, true);

  /** 目前要顯示的主畫面；新增流程與邀請卡片是疊在上一個分頁畫面之上。 */
  function screen(r: string, s: string | undefined) {
    switch (r) {
      case "me":
        return <ProfileScreen />;
      case "monthly":
        return s ? <MonthDetailScreen monthKey={s} key={s} /> : <MonthlyScreen />;
      case "friends":
        return <FriendsScreen />;
      case "friend": {
        const foodId = route.segments[2];
        return foodId ? <FriendFoodScreen ownerId={s ?? ""} foodId={foodId} key={`${s}/${foodId}`} /> : <FriendScreen id={s ?? ""} key={s} />;
      }
      case "food":
        return <DetailScreen id={s ?? ""} key={s} />;
      case "collection":
        return <CollectionScreen />;
      case "quests":
        return <QuestsScreen />;
      case "achievements":
        return <AchievementsScreen />;
      case "points":
        return <PointsScreen />;
      case "rewards":
        return s ? <RewardDetail id={s} key={s} /> : <RewardsScreen />;
      case "wallet":
        return s ? <VoucherScreen id={s} key={s} /> : <WalletScreen />;
      case "merchant":
        return <MerchantScreen />;
      case "demo":
        return <DemoScreen />;
      default:
        return (
          <MapScreen
            focusId={r === "map" ? (route.query.get("focus") ?? undefined) : undefined}
            friendView={r === "map" ? (route.query.get("friend") ?? undefined) : undefined}
            previewPrompt={r === "map" && route.query.get("prompt") === "monthly"}
            suppressPrompt={root === "add" || root === "invite"}
          />
        );
    }
  }

  const overlay = root === "add" || root === "invite";
  const base = root === "add" ? lastRoot.current : root === "invite" ? "map" : root;

  return (
    <div class="app">
      {screen(base, overlay ? undefined : sub)}

      {root === "add" && <AddFlow onClose={closeAdd} />}
      {root === "invite" && <InviteCard code={sub ?? ""} onClose={() => go("/map", true)} />}

      {showNav && (
        <nav class="bottom-nav" aria-label="主要導覽">
          <button class={navTab === "map" ? "on" : ""} onClick={() => go("/map")} data-testid="nav-map" aria-current={navTab === "map"}>
            <IconMap />
            <span>地圖</span>
          </button>
          <button class={navTab === "collection" ? "on" : ""} onClick={() => go("/collection")} data-testid="nav-collection" aria-current={navTab === "collection"}>
            <IconGrid />
            <span>圖鑑</span>
          </button>
          <button class="fab" onClick={() => go("/add")} aria-label="新增美食" data-testid="fab">
            {navTab === "map" ? <IconCamera width={28} height={28} /> : <IconPlus width={30} height={30} />}
          </button>
          <button class={navTab === "quests" ? "on" : ""} onClick={() => go("/quests")} data-testid="nav-quests" aria-current={navTab === "quests"}>
            <span class="nav-ico">
              <IconTask />
              {badge > 0 && (
                <i class="nav-badge" data-testid="quest-badge" aria-label={`${badge} 個任務可領取`}>
                  {badge}
                </i>
              )}
            </span>
            <span>任務</span>
          </button>
          <button class={navTab === "rewards" ? "on" : ""} onClick={() => go("/rewards")} data-testid="nav-rewards" aria-current={navTab === "rewards"}>
            <IconGift />
            <span>獎勵</span>
          </button>
        </nav>
      )}

      <Toaster />
    </div>
  );
}

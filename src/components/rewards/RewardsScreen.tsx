import { useState } from "preact/hooks";
import { KIND_LABEL } from "../../rewards/catalog";
import { AVAILABILITY_TEXT } from "../../rewards/redeem";
import type { RedemptionView } from "../../rewards/snapshot";
import { formatTaipei } from "../../rewards/time";
import { useSnapshot } from "../../rewards/useRewards";
import type { RewardKind } from "../../rewards/types";
import { go } from "../../router";
import { EmptyState } from "../common";
import { DemoBanner, LoadFail, PointsChip, RewardArt, VoucherPill } from "./parts";

function Tabs({ on }: { on: "rewards" | "wallet" }) {
  return (
    <div class="segmented rw-tabs" role="tablist" aria-label="獎勵">
      <button class={on === "rewards" ? "on" : ""} role="tab" aria-selected={on === "rewards"} onClick={() => go("/rewards", true)} data-testid="tab-rewards">
        兌換中心
      </button>
      <button class={on === "wallet" ? "on" : ""} role="tab" aria-selected={on === "wallet"} onClick={() => go("/wallet", true)} data-testid="tab-wallet">
        我的票券
      </button>
    </div>
  );
}

const KIND_FILTERS: { id: "all" | RewardKind; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "coupon", label: "優惠券" },
  { id: "discount", label: "限時折扣" },
  { id: "partner-event", label: "合作活動" },
  { id: "souvenir", label: "紀念品" },
];

export function RewardsScreen() {
  const { snap, error, loading, reload } = useSnapshot();
  const [kind, setKind] = useState<"all" | RewardKind>("all");
  const list = (snap?.rewards ?? []).filter((r) => kind === "all" || r.def.kind === kind);

  return (
    <section class="screen tab-screen" data-testid="screen-rewards">
      <header class="topbar">
        <h1>獎勵</h1>
        <PointsChip balance={snap?.balance ?? null} />
      </header>
      <Tabs on="rewards" />
      {error && <LoadFail message={error} onRetry={reload} />}
      {loading && !snap && !error && <p class="loading" data-testid="rewards-loading">載入中…</p>}
      {snap && (
        <div class="rw-body">
          <DemoBanner />
          <div class="sortbar kind-filter" role="group" aria-label="類別">
            {KIND_FILTERS.map((f) => (
              <button key={f.id} class={kind === f.id ? "on" : ""} onClick={() => setKind(f.id)} data-testid={`kind-${f.id}`}>
                {f.label}
              </button>
            ))}
          </div>
          {list.length === 0 && <EmptyState title="這個分類目前沒有獎勵" body="換個分類看看。" />}
          <ul class="reward-grid" data-testid="reward-list">
            {list.map((r) => (
              <li key={r.def.id}>
                <button class={`reward-card ${r.availability}`} onClick={() => go(`/rewards/${r.def.id}`)} data-testid="reward-card" data-reward={r.def.id} data-avail={r.availability}>
                  <RewardArt kind={r.def.art} />
                  <span class="reward-kind">{KIND_LABEL[r.def.kind]}</span>
                  <span class="reward-name" data-testid="reward-name">
                    {r.def.name}
                  </span>
                  <span class="reward-merchant">{r.merchant?.name}</span>
                  <span class="reward-meta">
                    <b data-testid="reward-cost">{r.def.cost} 點</b>
                    <span data-testid="reward-stock">{r.def.supply === 0 ? "已兌換完畢" : `剩 ${r.remaining}/${r.def.supply}`}</span>
                  </span>
                  {r.availability !== "ok" && (
                    <span class={`reward-state ${r.availability}`} data-testid="reward-state">
                      {AVAILABILITY_TEXT[r.availability]}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

type WalletFilter = "all" | "active" | "finished" | "void";
const ACTIVE = new Set(["issued", "redeemed", "ready"]);

function matches(r: RedemptionView, f: WalletFilter) {
  if (f === "all") return true;
  if (f === "active") return ACTIVE.has(r.view);
  if (f === "finished") return r.view === "used" || r.view === "done";
  return r.view === "expired" || r.view === "refunded";
}

export function WalletScreen() {
  const { snap, error, loading, reload } = useSnapshot();
  const [filter, setFilter] = useState<WalletFilter>("all");
  const list = (snap?.redemptions ?? []).filter((r) => matches(r, filter));

  return (
    <section class="screen tab-screen" data-testid="screen-wallet">
      <header class="topbar">
        <h1>獎勵</h1>
        <PointsChip balance={snap?.balance ?? null} />
      </header>
      <Tabs on="wallet" />
      {error && <LoadFail message={error} onRetry={reload} />}
      {loading && !snap && !error && <p class="loading" data-testid="rewards-loading">載入中…</p>}
      {snap && (
        <div class="rw-body">
          <DemoBanner>：以下票券都是示範，不可實際使用。</DemoBanner>
          <div class="sortbar" role="group" aria-label="篩選">
            {([["all", "全部"], ["active", "可使用／待領取"], ["finished", "已完成"], ["void", "過期／退點"]] as const).map(([k, label]) => (
              <button key={k} class={filter === k ? "on" : ""} onClick={() => setFilter(k)} data-testid={`wallet-filter-${k}`}>
                {label}
              </button>
            ))}
          </div>
          {snap.redemptions.length === 0 ? (
            <EmptyState title="還沒有兌換紀錄" body="到兌換中心用點數換一張示範票券，流程會留在這裡。" action={{ label: "去兌換中心", onClick: () => go("/rewards") }} />
          ) : list.length === 0 ? (
            <p class="muted-text center" data-testid="wallet-empty">這個分類沒有票券</p>
          ) : (
            <ul class="wallet-list" data-testid="wallet-list">
              {list.map((r) => (
                <li key={r.id}>
                  <button class="wallet-row" onClick={() => go(`/wallet/${r.id}`)} data-testid="wallet-row" data-id={r.id} data-view={r.view} data-kind={r.kind}>
                    <RewardArt kind={artOf(r.rewardId)} class="mini" />
                    <span class="wallet-main">
                      <span class="wallet-name" data-testid="wallet-name">
                        {r.name}
                      </span>
                      <span class="wallet-sub">
                        {r.merchantName} · {formatTaipei(r.createdAt)} 兌換
                      </span>
                    </span>
                    <VoucherPill view={r.view} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

import { findReward } from "../../rewards/catalog";
function artOf(rewardId: string) {
  return findReward(rewardId)?.art ?? "ticket";
}

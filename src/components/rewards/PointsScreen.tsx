import { RULES } from "../../rewards/config";
import { formatTaipei } from "../../rewards/time";
import { useSnapshot } from "../../rewards/useRewards";
import type { LedgerEntry } from "../../rewards/types";
import { go } from "../../router";
import { EmptyState } from "../common";
import { LoadFail, Pill, SubHeader } from "./parts";

const TYPE_TEXT: Record<LedgerEntry["type"], { label: string; tone: "ok" | "warn" | "muted" | "info" }> = {
  earn: { label: "獲得", tone: "ok" },
  spend: { label: "兌換", tone: "warn" },
  refund: { label: "退點", tone: "info" },
  adjust: { label: "調整", tone: "muted" },
};

export function PointsScreen() {
  const { snap, error, loading, reload } = useSnapshot();
  return (
    <section class="screen sub-screen" data-testid="screen-points">
      <SubHeader title="收藏點數" back="/quests" />
      {error && <LoadFail message={error} onRetry={reload} />}
      {loading && !snap && !error && <p class="loading" data-testid="rewards-loading">載入中…</p>}
      {snap && (
        <div class="rw-body">
          <div class="balance-card" data-testid="balance-card">
            <span class="balance-label">目前點數</span>
            <span class="balance-num" data-testid="balance-num">
              {snap.balance}
            </span>
            <span class="balance-sub">
              共 {snap.ledger.length} 筆紀錄 ·{" "}
              <span data-testid="ledger-check" class={snap.ledgerCheck.ok ? "ok-text" : "bad-text"}>
                {snap.ledgerCheck.ok ? "帳本對帳通過" : "帳本對帳異常"}
              </span>
            </span>
          </div>

          {snap.ledger.length === 0 ? (
            <EmptyState title="還沒有點數紀錄" body="完成每日任務、解鎖成就就能獲得收藏點數。" action={{ label: "看看今日任務", onClick: () => go("/quests") }} />
          ) : (
            <ul class="ledger" data-testid="ledger">
              {snap.ledger.map((e) => (
                <li key={e.seq} class="ledger-row" data-testid="ledger-row" data-type={e.type} data-amount={e.amount}>
                  <div class="ledger-main">
                    <div class="ledger-title">
                      <Pill tone={TYPE_TEXT[e.type].tone}>{TYPE_TEXT[e.type].label}</Pill>
                      <span class="ledger-label">{e.label}</span>
                    </div>
                    <span class="ledger-time">
                      {formatTaipei(e.at)} · 餘額 {e.balanceAfter}
                    </span>
                  </div>
                  <span class={`ledger-amt ${e.amount > 0 ? "plus" : "minus"}`}>
                    {e.amount > 0 ? "+" : ""}
                    {e.amount}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <p class="muted-text small">點數只存在這台裝置，不會上傳。示範系統的點數沒有任何現實價值。</p>
          {RULES.demoTools && (
            <button class="btn link" onClick={() => go("/demo")} data-testid="open-demo">
              示範工具
            </button>
          )}
        </div>
      )}
    </section>
  );
}

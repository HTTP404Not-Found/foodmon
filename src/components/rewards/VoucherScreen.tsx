import { useState } from "preact/hooks";
import { findReward } from "../../rewards/catalog";
import { cancelRedemption } from "../../rewards/redeem";
import { formatTaipei } from "../../rewards/time";
import { errMsg, notifyRewardsChanged, useSnapshot } from "../../rewards/useRewards";
import type { VoucherView } from "../../rewards/types";
import { go } from "../../router";
import { toast } from "../../ui";
import { ConfirmDialog, EmptyState } from "../common";
import { DemoBanner, DemoQr, LoadFail, RewardArt, SubHeader, VoucherPill } from "./parts";

const HINT: Record<VoucherView, string> = {
  issued: "未使用。到店出示下方 QR Code 與兌換碼，由店家核銷。（示範票券，實際上不可使用）",
  redeemed: "已兌換，等待示範店家備妥商品。備妥後會變成「待領取」。",
  ready: "商品已備妥，請到取貨點出示取貨碼領取。",
  used: "這張票券已經使用，不能再次核銷。",
  done: "已領取完成。",
  expired: "已超過有效期限，不能再使用，也不退點。",
  refunded: "已取消並退點，這張票券作廢。",
};

export function VoucherScreen({ id }: { id: string }) {
  const { snap, error, loading, reload } = useSnapshot();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const r = snap?.redemptions.find((x) => x.id === id);
  const def = r ? findReward(r.rewardId) : undefined;

  async function cancel() {
    if (busy || !r) return;
    setBusy(true);
    try {
      const res = await cancelRedemption(r.id);
      toast(`已取消並退回 ${r.cost} 點（餘額 ${res.balance}）`, "ok");
    } catch (e) {
      toast(`無法取消：${errMsg(e)}`, "error", 4500);
    } finally {
      setBusy(false);
      setAsking(false);
      notifyRewardsChanged();
    }
  }

  const active = r && (r.view === "issued" || r.view === "redeemed" || r.view === "ready");
  const canCancel =
    !!r && (r.view === "issued" || r.view === "redeemed") && r.refundableUntil > r.createdAt && (snap?.now ?? 0) <= r.refundableUntil;

  return (
    <section class="screen sub-screen" data-testid="screen-voucher" data-id={id}>
      <SubHeader title="我的票券" back="/wallet" />
      {error && <LoadFail message={error} onRetry={reload} />}
      {loading && !snap && !error && <p class="loading" data-testid="rewards-loading">載入中…</p>}
      {snap && !r && <EmptyState title="找不到這張票券" body="它可能已被清除。" action={{ label: "回我的票券", onClick: () => go("/wallet", true) }} />}
      {snap && r && (
        <div class="rw-body detail-body">
          <DemoBanner>：這是示範票券，不可在任何店家使用。</DemoBanner>
          <div class="voucher-head">
            {def && <RewardArt kind={def.art} class="mini" />}
            <div>
              <h2 data-testid="voucher-name">{r.name}</h2>
              <p class="muted-text">{r.merchantName}</p>
            </div>
            <VoucherPill view={r.view} />
          </div>
          <p class={`voucher-hint ${r.view}`} data-testid="voucher-hint">
            {HINT[r.view]}
          </p>

          <div class="voucher-code-box">
            {active ? <DemoQr code={r.code} /> : <DemoQr code={r.code} dim label={r.view === "expired" ? "已過期" : r.view === "refunded" ? "已退點" : "已使用"} />}
            <div class="code-label">{r.kind === "souvenir" ? "取貨碼" : "兌換碼"}</div>
            <div class={`code ${active ? "" : "void"}`} data-testid="voucher-code">
              {r.code}
            </div>
          </div>

          <dl class="facts">
            <dt>適用門市</dt>
            <dd>{r.outlets.join("、")}</dd>
            <dt>有效期限</dt>
            <dd data-testid="voucher-valid">{formatTaipei(r.validUntil)} 前（台北時間）</dd>
            <dt>使用限制</dt>
            <dd>{r.restrictions.join("；")}</dd>
          </dl>

          <h3 class="sec-title">狀態紀錄</h3>
          <ol class="timeline" data-testid="voucher-timeline">
            <li>
              <b>已兌換</b>
              <span>
                {formatTaipei(r.createdAt)} · 扣 {r.cost} 點
              </span>
            </li>
            {r.readyAt && (
              <li>
                <b>待領取</b>
                <span>{formatTaipei(r.readyAt)} 店家備妥</span>
              </li>
            )}
            {r.usedAt && (
              <li>
                <b>已使用</b>
                <span>{formatTaipei(r.usedAt)} 店家核銷</span>
              </li>
            )}
            {r.doneAt && (
              <li>
                <b>已完成</b>
                <span>{formatTaipei(r.doneAt)} 領取完成</span>
              </li>
            )}
            {r.refundedAt && (
              <li>
                <b>已退點</b>
                <span>
                  {formatTaipei(r.refundedAt)} · 退回 {r.cost} 點
                </span>
              </li>
            )}
            {r.view === "expired" && (
              <li>
                <b>已過期</b>
                <span>{formatTaipei(r.validUntil)}</span>
              </li>
            )}
          </ol>

          <div class="voucher-actions">
            {active && (
              <button class="btn ghost block" onClick={() => go(`/merchant?code=${encodeURIComponent(r.code)}`)} data-testid="to-merchant">
                前往示範店家核銷台
              </button>
            )}
            {canCancel && (
              <button class="btn danger-ghost block" onClick={() => setAsking(true)} data-testid="cancel-redeem">
                取消兌換並退點
              </button>
            )}
          </div>
        </div>
      )}
      {asking && r && (
        <ConfirmDialog
          title="取消兌換並退點？"
          body={`這張票券會作廢，退回 ${r.cost} 點，庫存也會回補。`}
          confirmLabel={busy ? "處理中…" : "取消並退點"}
          cancelLabel="先不要"
          danger
          onCancel={() => !busy && setAsking(false)}
          onConfirm={cancel}
        />
      )}
    </section>
  );
}

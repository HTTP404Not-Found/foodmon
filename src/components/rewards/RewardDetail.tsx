import { useRef, useState } from "preact/hooks";
import { findMerchant, findReward, KIND_LABEL } from "../../rewards/catalog";
import { AVAILABILITY_TEXT, redeem } from "../../rewards/redeem";
import { formatTaipeiDate } from "../../rewards/time";
import { errMsg, notifyRewardsChanged, useSnapshot } from "../../rewards/useRewards";
import { go } from "../../router";
import { newId } from "../../store";
import { toast } from "../../ui";
import { ConfirmDialog, EmptyState } from "../common";
import { DemoBanner, LoadFail, RewardArt, SubHeader } from "./parts";

const METHOD_TEXT = {
  qr: "到店出示 QR Code 與兌換碼，由店家核銷",
  code: "到店口頭出示兌換碼，由店家核銷",
  pickup: "到取貨點出示取貨碼領取（沒有宅配，不需要填寫地址或電話）",
} as const;

export function RewardDetail({ id }: { id: string }) {
  const def = findReward(id);
  const { snap, error, loading, reload } = useSnapshot();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const reqId = useRef("");

  if (!def)
    return (
      <section class="screen sub-screen" data-testid="screen-reward-detail">
        <SubHeader title="獎勵" back="/rewards" />
        <EmptyState title="找不到這個獎勵" body="它可能已經下架。" action={{ label: "回兌換中心", onClick: () => go("/rewards", true) }} />
      </section>
    );

  const view = snap?.rewards.find((r) => r.def.id === def.id);
  const merchant = findMerchant(def.merchantId);

  function ask() {
    reqId.current = newId(); // 每次開啟確認視窗產生一次；連點確認只會用同一個編號
    setAsking(true);
  }

  async function confirm() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const r = await redeem(def!.id, reqId.current);
      setAsking(false);
      toast(r.duplicate ? "這筆兌換已經處理過，沒有重複扣點" : `兌換成功，已扣 ${def!.cost} 點（餘額 ${r.balance}）`, "ok");
      notifyRewardsChanged();
      go(`/wallet/${r.redemption.id}`);
    } catch (e) {
      setAsking(false);
      toast(`兌換失敗：${errMsg(e)}（沒有扣點）`, "error", 4500);
      notifyRewardsChanged();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const avail = view?.availability;
  const balance = snap?.balance ?? 0;

  return (
    <section class="screen sub-screen" data-testid="screen-reward-detail" data-reward={def.id}>
      <SubHeader title="獎勵內容" back="/rewards" />
      {error && <LoadFail message={error} onRetry={reload} />}
      {loading && !snap && !error && <p class="loading" data-testid="rewards-loading">載入中…</p>}
      <div class="rw-body detail-body">
        <DemoBanner />
        <RewardArt kind={def.art} class="hero" />
        <div class="detail-head">
          <span class="reward-kind">{KIND_LABEL[def.kind]}</span>
          <h2 data-testid="reward-detail-name">{def.name}</h2>
          <p>{def.description}</p>
        </div>

        <dl class="facts" data-testid="reward-facts">
          <dt>合作店家</dt>
          <dd data-testid="fact-merchant">{merchant?.name}</dd>
          <dt>適用門市</dt>
          <dd data-testid="fact-outlets">{def.outlets.join("、")}</dd>
          <dt>所需點數</dt>
          <dd data-testid="fact-cost">{def.cost} 點</dd>
          <dt>供給量</dt>
          <dd data-testid="fact-stock">
            {def.supply === 0 ? "已兌換完畢" : `共 ${def.supply} 份，剩 ${view?.remaining ?? def.supply} 份`}
          </dd>
          <dt>每人限量</dt>
          <dd>{def.perUserLimit} 份</dd>
          <dt>活動期間</dt>
          <dd data-testid="fact-event">
            {formatTaipeiDate(def.eventStart)} – {formatTaipeiDate(def.eventEnd)}（台北時間）
          </dd>
          <dt>票券效期</dt>
          <dd>兌換後 {def.validDays} 天內</dd>
          <dt>兌換方式</dt>
          <dd>{METHOD_TEXT[def.method]}</dd>
          <dt>取消／退點</dt>
          <dd>{def.refundWindowMin > 0 ? `兌換後 ${def.refundWindowMin} 分鐘內，且尚未使用／備妥，可取消並退點` : "不可取消"}</dd>
        </dl>

        <div class="restrictions">
          <h3>使用限制</h3>
          <ul>
            {def.restrictions.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>

        <div class="redeem-bar">
          {avail && avail !== "ok" && (
            <p class={`avail-note ${avail}`} data-testid="avail-note">
              {AVAILABILITY_TEXT[avail]}
              {avail === "insufficient" ? `（還差 ${def.cost - balance} 點）` : ""}
            </p>
          )}
          <button class="btn primary block" disabled={!view || avail !== "ok" || busy} onClick={ask} data-testid="redeem-btn">
            {avail === "ok" ? `用 ${def.cost} 點兌換` : avail ? AVAILABILITY_TEXT[avail] : "載入中…"}
          </button>
        </div>
      </div>

      {asking && (
        <ConfirmDialog
          title="確認兌換？"
          body={`將扣除 ${def.cost} 點（餘額 ${balance} → ${balance - def.cost}）。兌換成功才會扣點，並立即發出示範票券。`}
          confirmLabel={busy ? "處理中…" : "確認兌換"}
          onCancel={() => !busy && setAsking(false)}
          onConfirm={confirm}
        />
      )}
    </section>
  );
}

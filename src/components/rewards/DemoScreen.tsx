import { useState } from "preact/hooks";
import { validateCatalog } from "../../rewards/catalog";
import { RULES } from "../../rewards/config";
import { grantDemoPoints, resetClock, resetRewardsData } from "../../rewards/demo";
import { formatTaipei, formatTaipeiDate } from "../../rewards/time";
import { errMsg, notifyRewardsChanged, useSnapshot } from "../../rewards/useRewards";
import { newId } from "../../store";
import { toast } from "../../ui";
import { ConfirmDialog } from "../common";
import { LoadFail, SubHeader } from "./parts";

export function DemoScreen() {
  const { snap, error, loading, reload } = useSnapshot();
  const [asking, setAsking] = useState(false);
  const catalogErrors = validateCatalog();

  async function grant() {
    try {
      const bal = await grantDemoPoints(newId());
      toast(`已加 ${RULES.demoGrantPoints} 點示範點數（餘額 ${bal}）`, "ok");
    } catch (e) {
      toast(errMsg(e), "error");
    }
    notifyRewardsChanged();
  }

  async function reset() {
    try {
      await resetRewardsData();
      toast("已清除所有任務、點數與票券資料（食物收藏沒有動）", "ok", 4000);
    } catch (e) {
      toast(errMsg(e), "error");
    }
    setAsking(false);
    notifyRewardsChanged();
  }

  async function unguard() {
    try {
      await resetClock();
      toast("已重設時鐘防護", "ok");
    } catch (e) {
      toast(errMsg(e), "error");
    }
    notifyRewardsChanged();
  }

  return (
    <section class="screen sub-screen" data-testid="screen-demo">
      <SubHeader title="示範工具" back="/points" />
      {error && <LoadFail message={error} onRetry={reload} />}
      {loading && !snap && !error && <p class="loading">載入中…</p>}
      <div class="rw-body">
        <div class="banner warn">這些工具只在示範版提供（設定 RULES.demoTools）。正式版必須關閉，所有點數、庫存與核銷都改由後端處理。</div>

        <h3 class="sec-title">測試點數</h3>
        <button class="btn primary block" onClick={grant} data-testid="demo-grant">
          +{RULES.demoGrantPoints} 示範點數
        </button>

        <h3 class="sec-title">帳本對帳</h3>
        {snap && (
          <div class="card" data-testid="demo-ledger-check">
            <p>
              {snap.ledgerCheck.ok ? "通過" : "異常"}：{snap.ledgerCheck.count} 筆紀錄，帳上餘額 {snap.balance}，逐筆累計 {snap.ledgerCheck.balance}
            </p>
            {snap.ledgerCheck.errors.map((e) => (
              <p key={e} class="bad-text">
                {e}
              </p>
            ))}
          </div>
        )}

        <h3 class="sec-title">時鐘防護</h3>
        {snap && (
          <div class="card">
            <p>
              目前有效時間：{formatTaipei(snap.now)}（台北） ·{" "}
              {snap.clockSkewMs > 0 ? `裝置時間比有效時間慢 ${Math.round(snap.clockSkewMs / 60000)} 分鐘` : "與裝置時間一致"}
            </p>
            <button class="btn ghost" onClick={unguard} data-testid="demo-reset-clock">
              重設時鐘防護
            </button>
            <p class="muted-text small">重設等於讓防護失效，只供示範與測試。</p>
          </div>
        )}

        <h3 class="sec-title">獎勵目錄（唯讀）</h3>
        <div class="card" data-testid="demo-catalog">
          <p class={catalogErrors.length ? "bad-text" : "ok-text"}>設定檢查：{catalogErrors.length ? `${catalogErrors.length} 個問題` : "通過"}</p>
          {catalogErrors.map((e) => (
            <p key={e} class="bad-text">
              {e}
            </p>
          ))}
          <table class="mini-table">
            <thead>
              <tr>
                <th>獎勵</th>
                <th>點數</th>
                <th>庫存</th>
                <th>活動期間</th>
              </tr>
            </thead>
            <tbody>
              {snap?.rewards.map((r) => (
                <tr key={r.def.id}>
                  <td>{r.def.name}</td>
                  <td>{r.def.cost}</td>
                  <td>
                    {r.remaining}/{r.def.supply}
                  </td>
                  <td>
                    {formatTaipeiDate(r.def.eventStart)}–{formatTaipeiDate(r.def.eventEnd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p class="muted-text small">要修改任務、成就、獎勵、庫存與活動期間，請編輯 src/rewards/config.ts 與 catalog.ts（見 docs/ADMIN.md）。</p>
        </div>

        <h3 class="sec-title">資料</h3>
        <button class="btn danger-ghost block" onClick={() => setAsking(true)} data-testid="demo-reset">
          清除任務、點數與票券資料
        </button>
      </div>
      {asking && (
        <ConfirmDialog
          title="清除所有獎勵資料？"
          body="任務紀錄、點數、成就與票券都會被刪除，無法復原。食物收藏不受影響。"
          confirmLabel="清除"
          danger
          onCancel={() => setAsking(false)}
          onConfirm={reset}
        />
      )}
    </section>
  );
}

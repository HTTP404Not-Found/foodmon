import { useEffect, useState } from "preact/hooks";
import { DEMO_MERCHANTS } from "../../rewards/catalog";
import { lookupVoucher, merchantCompletePickup, merchantMarkReady, merchantUse, voucherView } from "../../rewards/redeem";
import { formatTaipei } from "../../rewards/time";
import { errMsg, notifyRewardsChanged, useSnapshot } from "../../rewards/useRewards";
import type { RedemptionRec } from "../../rewards/types";
import { useRoute } from "../../router";
import { toast } from "../../ui";
import { Banner } from "../common";
import { SubHeader, VoucherPill } from "./parts";

/**
 * 示範用的「合作店家端」。正式版這一頁不應存在於顧客 App：
 * 店家要用自己的後台／POS，並由後端驗證店員身分（見 docs/BACKEND-SPEC.md）。
 */
export function MerchantScreen() {
  const route = useRoute();
  const { snap } = useSnapshot();
  const [merchantId, setMerchantId] = useState(DEMO_MERCHANTS[0].id);
  const [pin, setPin] = useState("");
  const [code, setCode] = useState(route.query.get("code") ?? "");
  const [rec, setRec] = useState<RedemptionRec | null | undefined>(undefined);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const merchant = DEMO_MERCHANTS.find((m) => m.id === merchantId)!;

  async function lookup(c = code) {
    setResult(null);
    try {
      const r = await lookupVoucher(c);
      setRec(r);
      if (!r) setResult({ ok: false, text: "查無此代碼（示範代碼格式：DEMO-XXXX-XXXX）" });
    } catch (e) {
      setRec(undefined);
      setResult({ ok: false, text: errMsg(e) });
    }
  }

  useEffect(() => {
    const q = route.query.get("code");
    if (q) void lookup(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(kind: "use" | "ready" | "pickup") {
    if (busy) return;
    setBusy(true);
    setResult(null);
    try {
      const fn = kind === "use" ? merchantUse : kind === "ready" ? merchantMarkReady : merchantCompletePickup;
      const next = await fn(code, merchantId, pin);
      setRec(next);
      const text = kind === "use" ? "核銷成功" : kind === "ready" ? "已標記為待領取" : "已確認領取完成";
      setResult({ ok: true, text });
      toast(text, "ok");
      notifyRewardsChanged();
    } catch (e) {
      setResult({ ok: false, text: errMsg(e) });
    } finally {
      setBusy(false);
    }
  }

  const view = rec ? voucherView(rec, snap?.now ?? Date.now()) : null;

  return (
    <section class="screen sub-screen" data-testid="screen-merchant">
      <SubHeader title="示範店家核銷台" back="/wallet" />
      <div class="rw-body">
        <Banner kind="warn" testid="merchant-demo-note">
          這是「示範用」的店家端畫面，PIN 寫在程式裡，不是安全機制。正式版要由店家自己的系統與後端驗證店員身分。
        </Banner>

        <label class="field">
          <span>店家</span>
          <select value={merchantId} onChange={(e) => setMerchantId((e.target as HTMLSelectElement).value)} data-testid="merchant-select">
            {DEMO_MERCHANTS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label class="field">
          <span>店員 PIN（示範 PIN：{merchant.demoPin}）</span>
          <input type="password" inputMode="numeric" value={pin} onInput={(e) => setPin((e.target as HTMLInputElement).value)} placeholder="4 位數" data-testid="merchant-pin" autoComplete="off" />
        </label>
        <label class="field">
          <span>兌換碼／取貨碼</span>
          <input value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value)} placeholder="DEMO-XXXX-XXXX" data-testid="merchant-code" autoCapitalize="characters" autoComplete="off" />
        </label>
        <button class="btn ghost block" onClick={() => lookup()} data-testid="merchant-lookup">
          查詢
        </button>

        {rec && view && (
          <div class="card merchant-card" data-testid="merchant-record" data-view={view}>
            <div class="quest-head">
              <h3>{rec.name}</h3>
              <VoucherPill view={view} />
            </div>
            <p class="muted-text">
              {rec.merchantName} · {formatTaipei(rec.createdAt)} 兌換 · 有效至 {formatTaipei(rec.validUntil)}
            </p>
            <div class="merchant-actions">
              {rec.kind !== "souvenir" ? (
                <button class="btn primary block" disabled={busy} onClick={() => act("use")} data-testid="merchant-use">
                  核銷這張優惠券
                </button>
              ) : (
                <>
                  <button class="btn primary block" disabled={busy || rec.status !== "redeemed"} onClick={() => act("ready")} data-testid="merchant-ready">
                    備妥，標記為待領取
                  </button>
                  <button class="btn primary block" disabled={busy || rec.status !== "ready"} onClick={() => act("pickup")} data-testid="merchant-pickup">
                    顧客已領取，標記完成
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {result && (
          <Banner kind={result.ok ? "info" : "error"} testid="merchant-result">
            {result.text}
          </Banner>
        )}
      </div>
    </section>
  );
}

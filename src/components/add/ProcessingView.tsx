import { useEffect, useMemo, useState } from "preact/hooks";
import type { BgProgress, CutoutResult } from "../../bg";
import { Banner } from "../common";
import { IconRefresh } from "../icons";

interface Props {
  source: Blob;
  onDone(result: CutoutResult): void;
  onCancel(): void;
  cancelLabel?: string;
}

const RUNNING_MESSAGES = ["辨識主角食物中…", "把盤子和桌面分開…", "描出食物的輪廓…"];

export function ProcessingView({ source, onDone, onCancel, cancelLabel = "重拍" }: Props) {
  const [attempt, setAttempt] = useState(0);
  const [prog, setProg] = useState<BgProgress>({ phase: "loading-model", ratio: 0 });
  const [err, setErr] = useState<string | null>(null);
  const [msgIdx, setMsgIdx] = useState(0);

  const url = useMemo(() => URL.createObjectURL(source), [source]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  useEffect(() => {
    setErr(null);
    setProg({ phase: "loading-model", ratio: 0 });
    const ac = new AbortController();
    let alive = true;
    // 去背元件（含 onnxruntime，約 0.7 MB）延後到真正需要時才載入，讓 App 首頁更快開啟
    import("../../bg")
      .then(({ cutOutFood }) =>
        cutOutFood(source, { signal: ac.signal, onProgress: (p) => alive && setProg(p) }),
      )
      .then((r) => alive && onDone(r))
      .catch((e: unknown) => {
        if (!alive) return;
        const code = (e as { code?: string })?.code;
        if (code === "ABORTED") return;
        const msg = (e as Error)?.message ?? String(e);
        if ((e as Error)?.name === "BgError") setErr(msg);
        else if (/dynamically imported module|Failed to fetch|Importing a module script failed/i.test(msg))
          setErr("無法載入去背元件。請連上網路後重試（第一次使用需要網路）。");
        else setErr(`去背失敗：${msg}`);
      });
    return () => {
      alive = false;
      ac.abort();
    };
    // onDone 只在成功時呼叫一次，不需要列為相依
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, attempt]);

  useEffect(() => {
    if (err) return;
    const t = setInterval(() => setMsgIdx((i) => (i + 1) % RUNNING_MESSAGES.length), 2200);
    return () => clearInterval(t);
  }, [err]);

  const pct = Math.round(prog.ratio * 100);
  const loading = prog.phase === "loading-model";

  return (
    <section class="screen processing" data-testid="step-processing">
      <div class="proc-stage">
        <img src={url} alt="待去背的照片" class={`proc-img ${err ? "dim" : ""}`} />
        {!err && <div class="scanline" aria-hidden="true" />}
        <span class="corner tl" />
        <span class="corner tr" />
        <span class="corner bl" />
        <span class="corner br" />
      </div>

      {!err && (
        <div class="proc-info" data-testid="processing-status">
          <p class="proc-title">{loading ? "準備本機去背模型…" : RUNNING_MESSAGES[msgIdx]}</p>
          <div class="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={loading ? pct : undefined}>
            <div class={`bar ${loading ? "" : "indeterminate"}`} style={{ width: loading ? `${Math.max(4, pct)}%` : "40%" }} />
          </div>
          <p class="hint">
            {loading
              ? `${pct}%　首次使用需載入約 55 MB 的模型，之後會快取在這支裝置上。圖片全程在你的手機內處理，不會上傳。`
              : "正在你的裝置上去背，圖片不會上傳。"}
          </p>
          <button class="btn link" onClick={onCancel} data-testid="processing-cancel">
            取消
          </button>
        </div>
      )}

      {err && (
        <div class="proc-info" data-testid="processing-error">
          <Banner kind="error">{err}</Banner>
          <div class="row">
            <button class="btn primary" onClick={() => setAttempt((n) => n + 1)} data-testid="retry-btn">
              <IconRefresh width={18} height={18} /> 重新處理
            </button>
            <button class="btn ghost" onClick={onCancel} data-testid="processing-back">
              {cancelLabel}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

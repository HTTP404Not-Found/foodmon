import { useEffect, useMemo, useState } from "preact/hooks";
import type { CutoutResult } from "../../bg";
import { Banner } from "../common";
import { IconBack, IconRefresh } from "../icons";

interface Props {
  source: Blob;
  result: CutoutResult;
  onRetry(): void;
  onRetake(): void;
  onNext(): void;
  onBack(): void;
}

export function PreviewStep({ source, result, onRetry, onRetake, onNext, onBack }: Props) {
  const [view, setView] = useState<"cut" | "orig">("cut");
  const cutUrl = useMemo(() => URL.createObjectURL(result.blob), [result.blob]);
  const origUrl = useMemo(() => URL.createObjectURL(source), [source]);
  useEffect(() => () => URL.revokeObjectURL(cutUrl), [cutUrl]);
  useEffect(() => () => URL.revokeObjectURL(origUrl), [origUrl]);

  return (
    <section class="screen step-screen" data-testid="step-preview">
      <header class="topbar">
        <button class="round-btn" onClick={onBack} aria-label="返回">
          <IconBack />
        </button>
        <h1>預覽去背結果</h1>
        <span class="steps">2/5</span>
      </header>

      <div class="preview-stage checker" data-testid="preview-stage">
        <img
          src={view === "cut" ? cutUrl : origUrl}
          alt={view === "cut" ? "去背後的食物（透明背景）" : "原始照片"}
          class={view === "cut" ? "sticker big" : "orig"}
          data-testid="preview-img"
          data-view={view}
        />
      </div>

      <div class="segmented" role="group" aria-label="預覽模式">
        <button class={view === "cut" ? "on" : ""} onClick={() => setView("cut")} data-testid="view-cut">
          去背後
        </button>
        <button class={view === "orig" ? "on" : ""} onClick={() => setView("orig")} data-testid="view-orig">
          原圖
        </button>
      </div>

      {result.warnings.map((w) => (
        <Banner key={w} kind="warn" testid="quality-warning">
          {w}
        </Banner>
      ))}

      <div class="actions">
        <div class="row">
          <button class="btn ghost" onClick={onRetry} data-testid="reprocess-btn">
            <IconRefresh width={18} height={18} /> 重新處理
          </button>
          <button class="btn ghost" onClick={onRetake} data-testid="retake-btn">
            換一張
          </button>
        </div>
        <button class="btn primary block" onClick={onNext} data-testid="preview-next">
          效果不錯，下一步
        </button>
      </div>
    </section>
  );
}

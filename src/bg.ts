import removeBackground from "@imgly/background-removal";
import { downscaleToJpeg, trimCutout, ImageError, qualityWarnings } from "./image";

export { COVERAGE_MAX, COVERAGE_MIN, qualityWarnings } from "./image";

/**
 * 去背：使用 @imgly/background-removal（IS-Net，small 量化模型）。
 * - 在使用者的瀏覽器內以 onnxruntime-web 推論，圖片不會離開裝置。
 * - 模型與 wasm 由本專案 public/bgremoval 自行提供（見 scripts/copy-bg-assets.mjs），
 *   執行時不會連到 IMG.LY 或任何第三方 CDN。
 * - 免費、不需金鑰。授權為 AGPL-3.0（見 README）。
 */

export type BgErrorCode =
  | "ASSETS_MISSING"
  | "TIMEOUT"
  | "ABORTED"
  | "RUN_FAILED"
  | "EMPTY_RESULT"
  | "BAD_IMAGE";

export class BgError extends Error {
  constructor(
    public code: BgErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "BgError";
  }
}

export interface BgProgress {
  phase: "loading-model" | "running";
  /** 0~1；running 階段無細部進度，固定為 0 或 1 */
  ratio: number;
}

export interface CutoutResult {
  blob: Blob;
  w: number;
  h: number;
  /** 主體佔整張照片的比例（0~1） */
  coverage: number;
  /** 品質提醒（不阻擋流程） */
  warnings: string[];
  /** 送進模型的縮圖原檔（JPEG），儲存時一併留存 */
  original: Blob;
}


export function assetBase(): string {
  return new URL("bgremoval/", document.baseURI).href;
}

export interface RunOptions {
  onProgress?: (p: BgProgress) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** 模型初始化的「世代」：失敗後遞增，讓套件的內部快取失效（見 cutOutFood 內說明） */
let generation = 0;

/**
 * @param source 使用者拍的照片 / 相簿選的圖
 * 注意：底層函式庫不支援中途取消，abort / timeout 只會讓呼叫端停止等待。
 */
export async function cutOutFood(source: Blob, opts: RunOptions = {}): Promise<CutoutResult> {
  const { onProgress, signal, timeoutMs = 180_000 } = opts;
  if (signal?.aborted) throw new BgError("ABORTED", "已取消");

  let small: { blob: Blob; w: number; h: number };
  try {
    small = await downscaleToJpeg(source, 1024);
  } catch (e) {
    throw new BgError("BAD_IMAGE", e instanceof ImageError ? e.message : "無法讀取這張圖片");
  }

  const seen = new Map<string, { cur: number; total: number }>();
  let phase: BgProgress["phase"] = "loading-model";
  onProgress?.({ phase, ratio: 0 });

  // 套件內部用 lodash memoize 以「設定的 JSON」為鍵快取模型初始化的 Promise，連「失敗」也會被快取，
  // 導致模型載入失敗後再按「重新處理」只會立刻拿到同一個失敗結果、完全不會重新連線（E2E 實際重現過）。
  // 因此：只要這次任務失敗，就把 generation 加一，下一次呼叫的設定鍵就不同，會重新初始化；
  // 成功時不變動，後續辨識重用同一個已載入的模型（不會重複載入、也不會多佔記憶體）。
  const gen = generation;
  const job = removeBackground(small.blob, {
    publicPath: assetBase(),
    model: "small",
    output: { format: "image/png" },
    // fetch() 會忽略未知欄位，這裡只是為了讓失敗後的重試使用不同的快取鍵
    fetchArgs: { retryGeneration: gen },
    progress: (key, current, total) => {
      if (key.startsWith("fetch:")) {
        seen.set(key, { cur: current, total });
        let c = 0,
          t = 0;
        seen.forEach((v) => {
          c += v.cur;
          t += v.total;
        });
        onProgress?.({ phase: "loading-model", ratio: t ? Math.min(1, c / t) : 0 });
      } else if (key.startsWith("compute:")) {
        if (phase !== "running") {
          phase = "running";
        }
        onProgress?.({ phase: "running", ratio: total ? current / total : 0 });
      }
    },
  });

  job.catch(() => {
    if (generation === gen) generation++;
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const guard = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new BgError("TIMEOUT", "去背花太久了，可能是手機效能不足或模型載入卡住")), timeoutMs);
    onAbort = () => reject(new BgError("ABORTED", "已取消"));
    signal?.addEventListener("abort", onAbort, { once: true });
  });

  let png: Blob;
  try {
    png = await Promise.race([job, guard]);
  } catch (e) {
    if (e instanceof BgError) throw e;
    const msg = String((e as Error)?.message ?? e);
    if (/publicPath|Resource metadata|not found|Failed to fetch|NetworkError/i.test(msg)) {
      throw new BgError("ASSETS_MISSING", "找不到去背模型檔案（可能離線且尚未快取過）。請連上網路後重試。");
    }
    throw new BgError("RUN_FAILED", `去背失敗：${msg}`);
  } finally {
    if (timer) clearTimeout(timer);
    if (onAbort) signal?.removeEventListener("abort", onAbort);
  }

  try {
    const t = await trimCutout(png);
    return {
      blob: t.blob,
      w: t.w,
      h: t.h,
      coverage: t.coverage,
      warnings: qualityWarnings(t.coverage),
      original: small.blob,
    };
  } catch (e) {
    throw new BgError("EMPTY_RESULT", e instanceof Error ? e.message : "去背結果無法使用");
  }
}

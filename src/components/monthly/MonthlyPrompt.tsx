import { useEffect, useRef, useState } from "preact/hooks";
import { inviteUrl } from "../../social/identity";
import { monthEndMs, monthShort } from "../../social/month";
import { candidatesOf, castVote } from "../../social/monthly";
import { useSocial } from "../../social/store";
import type { MonthlyVote } from "../../social/types";
import { cutoutUrl, useFoods } from "../../store";
import { TASTE, categoryLabel, type FoodRecord } from "../../types";
import { toast } from "../../ui";
import { DAY } from "../../rewards/time";
import { Sticker } from "../common";
import { IconBack, IconClose, IconCrown, IconDownload, IconShare } from "../icons";
import { errText } from "../social/parts";
import { APP_NAME } from "../social/ProfileScreen";
import { renderFavoriteCard } from "./shareCard";

const canShareFile = (f: File) => {
  try {
    return typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [f] });
  } catch {
    return false;
  }
};

function download(f: File) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(f);
  a.download = f.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/**
 * 月底「本月最愛」卡片（疊在地圖上）。
 * 左右滑動挑一道當月收藏 → 按「這是我最喜歡的！」→ 存成本月最愛，並立刻用手機的分享選單把圖卡（圖片）傳給朋友。
 *
 * 分享選單必須在使用者按下按鈕的「當下」打開（瀏覽器的規定），所以圖卡會在滑到那一道時就先畫好；
 * 按下時先開分享選單、同時存票。瀏覽器不支援分享圖片時，改成顯示圖卡＋「儲存圖片」。
 */
export function MonthlyPrompt({ monthKey, now, onClose }: { monthKey: string; now: number; onClose(): void }) {
  const s = useSocial();
  const { foods } = useFoods();
  const [cands] = useState<FoodRecord[]>(() => candidatesOf(monthKey, foods));
  const [idx, setIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ vote: MonthlyVote; file: File | null; points: number; shared: boolean } | null>(null);
  const files = useRef(new Map<string, File>());
  const [, bump] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);
  const me = s.me;
  const link = me ? inviteUrl(me) : "";
  const cur = cands[Math.min(idx, cands.length - 1)];
  const daysLeft = Math.max(1, Math.ceil((monthEndMs(monthKey) - now) / DAY));

  const shareText = (name: string) => `我的 ${monthShort(monthKey)}最愛是「${name}」！來 ${APP_NAME} 加我好友，一起收集美食：${link}`;

  async function renderFor(f: FoodRecord): Promise<File> {
    const hit = files.current.get(f.id);
    if (hit) return hit;
    const blob = await renderFavoriteCard({
      vote: { monthKey, name: f.name, category: f.category, taste: f.taste, thumb: f.cutout },
      ownerName: me?.name ?? "我",
      inviteUrl: link,
    });
    const file = new File([blob], `yum-catch-${monthKey}.png`, { type: "image/png" });
    files.current.set(f.id, file);
    bump((n) => n + 1);
    return file;
  }

  // 滑到哪一道就先畫好那一道的圖卡（停下 250 ms 後）
  useEffect(() => {
    if (!cur || done) return;
    const t = setTimeout(() => void renderFor(cur).catch(() => {}), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.id, done]);

  const onScroll = () => {
    const el = trackRef.current;
    if (!el || !el.clientWidth) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    if (i !== idx) setIdx(Math.max(0, Math.min(cands.length - 1, i)));
  };
  const goTo = (i: number) => {
    const n = Math.max(0, Math.min(cands.length - 1, i));
    setIdx(n);
    const el = trackRef.current;
    if (el) el.scrollTo({ left: n * el.clientWidth, behavior: "smooth" });
  };

  async function choose() {
    if (!cur || busy) return;
    setBusy(true);
    const food = cur;
    const ready = files.current.get(food.id) ?? null;
    // 1) 先開分享選單（必須在按下的當下）
    let shared = false;
    if (ready && canShareFile(ready)) {
      shared = true;
      navigator.share({ files: [ready], text: shareText(food.name), title: APP_NAME }).catch((e: Error) => {
        if (e.name !== "AbortError") toast("分享選單沒有打開，請按「分享圖片」再試一次", "info", 4000);
      });
    }
    // 2) 同時存成本月最愛
    try {
      const r = await castVote(monthKey, food.id);
      const file = ready ?? (await renderFor(food).catch(() => null));
      setDone({ vote: r.vote, file, points: r.points, shared });
      if (r.pointsError) toast("點數暫時無法發放，下次打開票選頁會自動補發", "info", 4500);
    } catch (e) {
      toast(errText(e), "error");
    }
    setBusy(false);
  }

  async function shareAgain() {
    if (!done) return;
    const f = done.file ?? (await renderFor(cands.find((x) => x.id === done.vote.foodId) ?? cur));
    if (canShareFile(f)) {
      navigator.share({ files: [f], text: shareText(done.vote.name), title: APP_NAME }).catch((e: Error) => {
        if (e.name !== "AbortError") toast("無法分享，請改用「儲存圖片」", "error");
      });
    } else {
      download(f);
      toast("這個瀏覽器不能直接分享圖片，已改成下載圖卡", "info", 4000);
    }
  }

  const previewUrl = useRef<string | null>(null);
  if (done?.file && !previewUrl.current) previewUrl.current = URL.createObjectURL(done.file);
  useEffect(() => () => void (previewUrl.current && URL.revokeObjectURL(previewUrl.current)), []);

  return (
    <div class="overlay mp-overlay" role="dialog" aria-modal="true" aria-label={`${monthShort(monthKey)}最愛`} data-testid="monthly-prompt" data-step={done ? "done" : "pick"}>
      <div class="mp-card">
        <button class="icon-btn mp-close" onClick={onClose} aria-label="關閉" data-testid="mp-close">
          <IconClose />
        </button>
        {!done ? (
          <>
            <p class="mp-kicker">
              <IconCrown width={16} height={16} /> 每月美食票選・{monthShort(monthKey)}只剩 {daysLeft} 天
            </p>
            <h2 class="mp-title">這個月你最喜歡哪一道？</h2>
            <div class="mp-stage">
              <div class="mp-track" ref={trackRef} onScroll={onScroll} data-testid="mp-track">
                {cands.map((f, i) => (
                  <div key={f.id} class="mp-slide" aria-hidden={i !== idx} data-testid="mp-slide" data-id={f.id}>
                    <div class="mp-art">
                      <Sticker src={cutoutUrl(f)} alt={f.name} class="fill" />
                    </div>
                    <b class="mp-name">{f.name}</b>
                    <small class="mp-meta">
                      {categoryLabel(f.category)}・{f.taste ? TASTE[f.taste].label : "尚未評價"}・{new Date(f.createdAt).getMonth() + 1}/{new Date(f.createdAt).getDate()}
                    </small>
                  </div>
                ))}
              </div>
              {cands.length > 1 && (
                <>
                  <button class="mp-arrow prev" onClick={() => goTo(idx - 1)} disabled={idx === 0} aria-label="上一道" data-testid="mp-prev">
                    <IconBack />
                  </button>
                  <button class="mp-arrow next" onClick={() => goTo(idx + 1)} disabled={idx >= cands.length - 1} aria-label="下一道" data-testid="mp-next">
                    <IconBack />
                  </button>
                </>
              )}
            </div>
            {cands.length > 1 && (
              <div class="mp-dots" aria-label={`第 ${idx + 1} 道，共 ${cands.length} 道`} data-testid="mp-dots" data-index={idx}>
                {cands.map((f, i) => (
                  <span key={f.id} class={i === idx ? "on" : ""} />
                ))}
              </div>
            )}
            <button class="btn mp-choose block" onClick={choose} disabled={busy} data-testid="mp-choose">
              <IconCrown width={20} height={20} /> 這是我最喜歡的！
            </button>
            <p class="mp-hint">選好後會打開手機的分享選單，把圖卡傳給朋友</p>
            <button class="btn link block" onClick={onClose} data-testid="mp-later">
              稍後再說
            </button>
          </>
        ) : (
          <>
            <p class="mp-kicker">
              <IconCrown width={16} height={16} /> 已選出 {monthShort(monthKey)}最愛{done.points ? `（+${done.points} 點）` : ""}
            </p>
            <h2 class="mp-title" data-testid="mp-done-name">
              {done.vote.name}
            </h2>
            {previewUrl.current ? <img class="mp-card-img" src={previewUrl.current} alt={`${done.vote.name} 的分享圖卡`} data-testid="mp-card-img" /> : <p class="loading">圖卡產生中…</p>}
            <div class="mp-done-actions">
              <button class="btn primary" onClick={shareAgain} data-testid="mp-share">
                <IconShare width={18} height={18} /> {done.shared ? "再分享一次" : "分享圖片"}
              </button>
              {done.file && (
                <button class="btn ghost" onClick={() => download(done.file!)} data-testid="mp-save">
                  <IconDownload width={18} height={18} /> 儲存圖片
                </button>
              )}
            </div>
            <button class="btn link block" onClick={onClose} data-testid="mp-finish">
              完成
            </button>
          </>
        )}
      </div>
    </div>
  );
}

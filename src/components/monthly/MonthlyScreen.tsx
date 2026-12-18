import { useEffect, useMemo, useState } from "preact/hooks";
import { MONTHLY_VOTE } from "../../rewards/config";
import { go } from "../../router";
import { inviteUrl } from "../../social/identity";
import { MONTH_RE, addMonths, canVote, deadlineText, monthKeyOf, monthLabel, monthShort, remainText, voteWindow } from "../../social/month";
import { candidatesOf, castVote, effectiveNow, friendVoteOf, myVote, receivedRecs, reconcileVotePoints, recommendToFriends, sentRecs, voteHistory } from "../../social/monthly";
import { friendFoodUrl, personById, useSocial } from "../../social/store";
import type { MonthlyVote } from "../../social/types";
import { cutoutUrl, useFoods } from "../../store";
import { TASTE, categoryLabel, type FoodRecord } from "../../types";
import { toast } from "../../ui";
import { Stars } from "../album";
import { Banner, EmptyState, Sticker } from "../common";
import { IconBack, IconCamera, IconChevronRight, IconClose, IconCrown, IconDownload, IconShare, IconUserPlus } from "../icons";
import { Avatar, DemoBadge, errText, timeAgo } from "../social/parts";
import { APP_NAME } from "../social/ProfileScreen";
import { renderFavoriteCard } from "./shareCard";

/* ---------------- 共用 ---------------- */

const thumbUrls = new WeakMap<Blob, string>();
export function voteThumbUrl(v: Pick<MonthlyVote, "thumb">): string | null {
  if (!v.thumb) return null;
  let u = thumbUrls.get(v.thumb);
  if (!u) {
    u = URL.createObjectURL(v.thumb);
    thumbUrls.set(v.thumb, u);
  }
  return u;
}

/** 有效時間（和任務獎勵共用時鐘防護），每 30 秒與切回頁面時更新 */
function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = () => effectiveNow().then((n) => alive && setNow(n));
    tick();
    const t = setInterval(tick, 30_000);
    const vis = () => !document.hidden && tick();
    document.addEventListener("visibilitychange", vis);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);
  return now;
}

function windowText(key: string, now: number, hasVote: boolean): string {
  const w = voteWindow(key, now);
  if (w.state === "open") return `投票到 ${deadlineText(w.deadline!)} 截止（${remainText(w.deadline!, now)}），截止前可以改選`;
  if (w.state === "grace") return hasVote ? "已選出，月份結束後不能再改" : `補投到 ${deadlineText(w.deadline!)} 截止（${remainText(w.deadline!, now)}）`;
  if (w.state === "future") return "這個月份還沒開始";
  return "票選已結束";
}

/* ---------------- 本月最愛卡片 ---------------- */

function FavoriteCard({ vote, label }: { vote: MonthlyVote; label: string }) {
  const url = voteThumbUrl(vote);
  return (
    <div class="fav-card" data-testid="fav-card" data-month={vote.monthKey} data-food={vote.foodId}>
      <span class="fav-kicker">
        <IconCrown width={16} height={16} /> {label}
      </span>
      <div class="fav-art">{url ? <Sticker src={url} alt={vote.name} class="fill" /> : <span class="fav-noimg">沒有圖片</span>}</div>
      <h3 class="fav-name" data-testid="fav-name">
        {vote.name}
      </h3>
      <p class="meta">
        {categoryLabel(vote.category)}・{vote.taste ? TASTE[vote.taste].label : "尚未評價"}・收藏於 {new Date(vote.foodCreatedAt).getMonth() + 1}/{new Date(vote.foodCreatedAt).getDate()}
      </p>
      <Stars taste={vote.taste} />
    </div>
  );
}

/* ---------------- 選擇候選 ---------------- */

function CandidatePicker({ monthKey, candidates, current, onDone, onCancel }: { monthKey: string; candidates: FoodRecord[]; current?: string; onDone(): void; onCancel?(): void }) {
  const [sel, setSel] = useState<string | null>(current ?? null);
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!sel || busy) return;
    setBusy(true);
    try {
      const r = await castVote(monthKey, sel);
      if (r.unchanged) toast("還是同一道，沒有變更", "info", 2000);
      else if (!r.first) toast(`已改選為「${r.vote.name}」`, "ok");
      else if (r.pointsError) toast(`已選出 ${monthShort(monthKey)}最愛「${r.vote.name}」；點數暫時無法發放，下次打開會自動補發`, "info", 5000);
      else toast(`已選出 ${monthShort(monthKey)}最愛「${r.vote.name}」${r.points ? `（+${r.points} 點）` : ""}`, "ok", 4500);
      onDone();
    } catch (e) {
      toast(errText(e), "error");
    }
    setBusy(false);
  }
  return (
    <div class="cand" data-testid="vote-picker">
      <p class="cand-hint">選一道這個月最喜歡的美食：</p>
      <ul class="cand-grid" role="radiogroup" aria-label={`${monthLabel(monthKey)}的候選美食`}>
        {candidates.map((f) => (
          <li key={f.id}>
            <button role="radio" aria-checked={sel === f.id} class={`cand-cell ${sel === f.id ? "on" : ""}`} onClick={() => setSel(f.id)} data-testid="vote-candidate" data-id={f.id}>
              <div class="cand-art">
                <Sticker src={cutoutUrl(f)} alt="" class="fill" />
              </div>
              <span class="cand-name">{f.name}</span>
              {sel === f.id && (
                <span class="cand-check" aria-hidden="true">
                  <IconCrown width={14} height={14} />
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <div class="cand-actions">
        {onCancel && (
          <button class="btn ghost" onClick={onCancel} data-testid="vote-cancel">
            取消
          </button>
        )}
        <button class="btn primary" onClick={submit} disabled={!sel || busy || sel === current} data-testid="vote-submit">
          <IconCrown width={18} height={18} /> {current ? "改選這道" : "選為最愛"}
        </button>
      </div>
    </div>
  );
}

/* ---------------- 分享與推薦 ---------------- */

function ShareActions({ vote }: { vote: MonthlyVote }) {
  const s = useSocial();
  const [rec, setRec] = useState(false);
  const me = s.me;
  if (!me) return null;
  const link = inviteUrl(me);
  const text = `我的 ${monthShort(vote.monthKey)}最愛是「${vote.name}」！來 ${APP_NAME} 加我好友，一起收集美食：${link}`;
  const canShareFiles = typeof navigator !== "undefined" && typeof navigator.canShare === "function";

  async function makeFile() {
    const blob = await renderFavoriteCard({ vote, ownerName: me!.name, inviteUrl: link });
    return new File([blob], `yum-catch-${vote.monthKey}.png`, { type: "image/png" });
  }
  async function save(file?: File) {
    const f = file ?? (await makeFile());
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("已儲存分享圖卡", "ok");
  }
  async function share() {
    try {
      const f = await makeFile();
      if (canShareFiles && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], text, title: APP_NAME });
      else await save(f); // 不支援分享圖片的瀏覽器：改成下載
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast(`無法分享：${(e as Error).message}`, "error");
    }
  }
  const sent = sentRecs(vote.monthKey, s.recs);
  return (
    <>
      <div class="share-row fav-share" data-testid="fav-share">
        <button class="share-btn" onClick={share} data-testid="fav-share-card">
          <span class="share-ico">
            <IconShare />
          </span>
          分享圖卡
        </button>
        <button class="share-btn" onClick={() => save().catch((e) => toast(`無法儲存：${(e as Error).message}`, "error"))} data-testid="fav-save-card">
          <span class="share-ico">
            <IconDownload />
          </span>
          儲存圖卡
        </button>
        <a class="share-btn" href={`https://line.me/R/share?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" data-testid="fav-line">
          <span class="share-ico line">LINE</span>
          LINE
        </a>
        <button class="share-btn" onClick={() => setRec(true)} data-testid="fav-recommend">
          <span class="share-ico">
            <IconUserPlus />
          </span>
          推薦給朋友
        </button>
      </div>
      {sent.length > 0 && (
        <p class="small muted-text sent-line" data-testid="fav-sent">
          已推薦給：{sent.map((r) => personById(r.toId, s).name).join("、")}
        </p>
      )}
      {rec && <RecommendSheet vote={vote} onClose={() => setRec(false)} />}
    </>
  );
}

function RecommendSheet({ vote, onClose }: { vote: MonthlyVote; onClose(): void }) {
  const s = useSocial();
  const already = new Set(sentRecs(vote.monthKey, s.recs).map((r) => r.toId));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const toggle = (id: string) => setPicked((p) => (p.has(id) ? new Set([...p].filter((x) => x !== id)) : new Set([...p, id])));
  async function send() {
    setBusy(true);
    try {
      const r = await recommendToFriends(vote.monthKey, [...picked], msg);
      toast(`已推薦給 ${r.length} 位朋友（示範版：對方收不到，要等接上伺服器）`, "ok", 4500);
      onClose();
    } catch (e) {
      toast(errText(e), "error");
      setBusy(false);
    }
  }
  const left = MONTHLY_VOTE.messageMax - [...msg].length;
  return (
    <div class="sheet-backdrop" onClick={onClose} data-testid="recommend-sheet">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="推薦給朋友" onClick={(e) => e.stopPropagation()}>
        <div class="sheet-grip" />
        <button class="icon-btn sheet-close" onClick={onClose} aria-label="關閉">
          <IconClose />
        </button>
        <h3 class="sheet-title">把「{vote.name}」推薦給朋友</h3>
        {s.friends.length === 0 ? (
          <p class="muted-text">還沒有朋友。到「朋友」頁加朋友後再來推薦。</p>
        ) : (
          <>
            <ul class="rec-friends">
              {s.friends.map((f) => {
                const p = personById(f.id, s);
                return (
                  <li key={f.id}>
                    <label class={`rec-friend ${picked.has(f.id) ? "on" : ""}`} data-testid="rec-friend" data-id={f.id}>
                      <input type="checkbox" checked={picked.has(f.id)} onChange={() => toggle(f.id)} />
                      <Avatar person={p} size={36} />
                      <span class="rec-friend-name">
                        {f.name} {f.source === "demo" && <DemoBadge />}
                      </span>
                      {already.has(f.id) && <span class="small muted-text">已推薦過</span>}
                    </label>
                  </li>
                );
              })}
            </ul>
            <label class="field">
              <span class="label">附言（選填，最多 {MONTHLY_VOTE.messageMax} 字）</span>
              <textarea rows={2} value={msg} onInput={(e) => setMsg((e.currentTarget as HTMLTextAreaElement).value)} placeholder="例如：這家一定要去！" data-testid="rec-message" />
            </label>
            {left < 0 && <p class="small bad-text">超過 {-left} 字</p>}
            <p class="small muted-text">示範版：沒有伺服器，推薦只會記在這支手機，朋友收不到。想現在就讓朋友看到，請用「分享圖卡」或「LINE」。</p>
            <button class="btn primary block" onClick={send} disabled={busy || picked.size === 0 || left < 0} data-testid="rec-send">
              推薦給 {picked.size} 位朋友
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------- 某個月份 ---------------- */

function MonthPanel({ monthKey, now, current }: { monthKey: string; now: number; current: boolean }) {
  const s = useSocial();
  const { foods } = useFoods();
  const [changing, setChanging] = useState(false);
  const vote = myVote(monthKey, s.votes);
  const cands = useMemo(() => candidatesOf(monthKey, foods), [monthKey, foods]);
  const open = canVote(monthKey, now, !!vote);
  const w = voteWindow(monthKey, now);

  return (
    <section class="card month-panel" data-testid="month-panel" data-month={monthKey} data-state={w.state} data-voted={vote ? "1" : "0"}>
      <header class="month-head">
        <h2>{monthLabel(monthKey)}</h2>
        {current && <span class="pill">本月</span>}
      </header>
      <p class="small muted-text" data-testid="month-window">
        {windowText(monthKey, now, !!vote)}
      </p>

      {vote && !changing && (
        <>
          <FavoriteCard vote={vote} label={current ? "本月最愛" : `${monthShort(monthKey)}最愛`} />
          {open && cands.length > 0 && (
            <button class="btn ghost block" onClick={() => setChanging(true)} data-testid="vote-change">
              改選
            </button>
          )}
          <ShareActions vote={vote} />
        </>
      )}
      {(!vote || changing) &&
        (open ? (
          cands.length > 0 ? (
            <>
              {!vote && (
                <p class="small ok-text" data-testid="vote-reward-hint">
                  每個月第一次選出最愛 +{MONTHLY_VOTE.reward} 點（改選不會重複給）
                </p>
              )}
              <CandidatePicker monthKey={monthKey} candidates={cands} current={vote?.foodId} onDone={() => setChanging(false)} onCancel={vote ? () => setChanging(false) : undefined} />
            </>
          ) : (
            <div class="month-empty" data-testid="month-empty">
              <p>這個月還沒有收藏，先拍一道美食吧！</p>
              <button class="btn primary" onClick={() => go("/add")}>
                <IconCamera width={18} height={18} /> 拍一道美食
              </button>
            </div>
          )
        ) : (
          <p class="muted-text" data-testid="month-none">
            {w.state === "future" ? "這個月份還沒開始。" : "這個月沒有選出最愛。"}
          </p>
        ))}
    </section>
  );
}

/* ---------------- 頁面 ---------------- */

/** 每月美食票選（#/monthly）：本月票選、補投、朋友的本月最愛、朋友推薦給你、每月紀錄 */
export function MonthlyScreen() {
  const s = useSocial();
  const now = useNow();

  useEffect(() => {
    if (!s.ready || s.error) return;
    reconcileVotePoints()
      .then((n) => n > 0 && toast(`已補發每月票選點數 +${n}`, "ok"))
      .catch(() => {});
  }, [s.ready]);

  if (!s.ready || now == null) return <section class="screen sub-screen"><p class="loading">載入中…</p></section>;
  const cur = monthKeyOf(now);
  const prev = addMonths(cur, -1);
  const prevWin = voteWindow(prev, now);
  const prevVote = myVote(prev, s.votes);
  const hist = voteHistory(s.votes);
  const friendFavs = s.friends
    .map((f) => {
      const v = friendVoteOf(f.id, cur, s.fvotes);
      const food = v ? s.foods.find((x) => x.ownerId === f.id && x.id === v.foodId) : undefined;
      return { f, food };
    })
    .filter((x) => x.food);
  const received = receivedRecs(s.recs);

  return (
    <section class="screen sub-screen monthly-screen" data-testid="screen-monthly">
      <header class="topbar">
        <button class="round-btn small" onClick={() => (history.length > 1 ? history.back() : go("/collection"))} aria-label="返回" data-testid="monthly-back">
          <IconBack />
        </button>
        <h1>每月美食票選</h1>
        <span />
      </header>
      <div class="rw-body">
        {s.error && <Banner kind="error">票選資料暫時無法使用：{s.error}</Banner>}

        {prevWin.state === "grace" && !prevVote && (
          <button class="card grace-card" onClick={() => go(`/monthly/${prev}`)} data-testid="grace-banner">
            <IconCrown />
            <span>
              <b>{monthShort(prev)}還沒選出最愛</b>
              <small>補投到 {deadlineText(prevWin.deadline!)} 截止</small>
            </span>
            <IconChevronRight />
          </button>
        )}

        <MonthPanel monthKey={cur} now={now} current />

        <h3 class="sec-title">朋友的本月最愛</h3>
        {friendFavs.length === 0 ? (
          <p class="muted-text small">朋友這個月還沒選出最愛。</p>
        ) : (
          <ul class="ffav-row" data-testid="friend-favs">
            {friendFavs.map(({ f, food }) => {
              const p = personById(f.id, s);
              return (
                <li key={f.id}>
                  <button class="ffav" onClick={() => go(`/friend/${f.id}/${food!.id}`)} data-testid="friend-fav" data-owner={f.id}>
                    <div class="ffav-art">
                      <Sticker src={friendFoodUrl(food!)} alt="" class="fill" />
                      <span class="ffav-crown" aria-hidden="true">
                        <IconCrown width={14} height={14} />
                      </span>
                    </div>
                    <span class="ffav-name">{food!.name}</span>
                    <span class="ffav-owner">
                      <Avatar person={p} size={20} /> {f.name}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <h3 class="sec-title">朋友推薦給你</h3>
        {received.length === 0 ? (
          <p class="muted-text small">還沒有朋友推薦美食給你。</p>
        ) : (
          <ul class="rec-list" data-testid="received-recs">
            {received.map((r) => {
              const p = personById(r.fromId, s);
              const food = s.foods.find((x) => x.ownerId === r.fromId && x.id === r.foodId);
              return (
                <li key={r.id}>
                  <button class="rec-item" onClick={() => food && go(`/friend/${r.fromId}/${r.foodId}`)} disabled={!food} data-testid="received-rec">
                    <div class="rec-art">{food ? <Sticker src={friendFoodUrl(food)} alt="" class="fill" /> : null}</div>
                    <span class="rec-text">
                      <span class="rec-from">
                        <Avatar person={p} size={20} /> <b>{p.name}</b> {p.isDemo && <DemoBadge />} 推薦 {monthShort(r.monthKey)}最愛
                      </span>
                      <b class="rec-name">{r.name}</b>
                      {r.message && <span class="rec-msg">「{r.message}」</span>}
                      <time class="small muted-text">{timeAgo(r.createdAt)}</time>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <h3 class="sec-title">每月紀錄</h3>
        {hist.length === 0 ? (
          <p class="muted-text small">選出第一個月份的最愛後，會記錄在這裡。</p>
        ) : (
          <ul class="hist-list" data-testid="vote-history">
            {hist.map((v) => {
              const url = voteThumbUrl(v);
              return (
                <li key={v.monthKey}>
                  <button class="hist-item" onClick={() => go(`/monthly/${v.monthKey}`)} data-testid="history-item" data-month={v.monthKey}>
                    <div class="hist-art">{url && <Sticker src={url} alt="" class="fill" />}</div>
                    <span class="hist-text">
                      <small>{monthLabel(v.monthKey)}</small>
                      <b>{v.name}</b>
                    </span>
                    <span class={`pill ${v.monthKey === cur ? "" : "muted"}`}>{v.monthKey === cur ? "本月" : canVote(v.monthKey, now, true) ? "可改" : "已鎖定"}</span>
                    <IconChevronRight />
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <p class="mp-preview-note small muted-text">
          每月最後 {MONTHLY_VOTE.promptDays} 天，還沒選的話，打開地圖會跳出「本月最愛」卡片提醒你。
          <button class="btn link" onClick={() => go("/map?prompt=monthly")} data-testid="preview-prompt">
            預覽月底卡片
          </button>
        </p>
      </div>
    </section>
  );
}

/** 某個月份的票選與紀錄（#/monthly/YYYY-MM） */
export function MonthDetailScreen({ monthKey }: { monthKey: string }) {
  const s = useSocial();
  const now = useNow();
  const bad = !MONTH_RE.test(monthKey);
  return (
    <section class="screen sub-screen monthly-screen" data-testid="screen-month" data-month={monthKey}>
      <header class="topbar">
        <button class="round-btn small" onClick={() => (history.length > 1 ? history.back() : go("/monthly"))} aria-label="返回" data-testid="month-back">
          <IconBack />
        </button>
        <h1>{bad ? "找不到月份" : monthLabel(monthKey)}</h1>
        <span />
      </header>
      <div class="rw-body">
        {bad ? (
          <EmptyState title="月份格式不正確" body="請從每月美食票選頁進入。" action={{ label: "回到票選", onClick: () => go("/monthly") }} />
        ) : !s.ready || now == null ? (
          <p class="loading">載入中…</p>
        ) : (
          <MonthPanel monthKey={monthKey} now={now} current={monthKey === monthKeyOf(now)} />
        )}
      </div>
    </section>
  );
}

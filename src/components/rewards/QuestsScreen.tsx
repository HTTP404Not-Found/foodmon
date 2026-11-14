import { useRef, useState } from "preact/hooks";
import { ACHIEVEMENTS, RULES } from "../../rewards/config";
import { claimQuest, type QuestStatus } from "../../rewards/quests";
import { formatCountdown, formatTaipei, formatTaipeiDate } from "../../rewards/time";
import { errMsg, notifyRewardsChanged, useSnapshot } from "../../rewards/useRewards";
import { INVALID_TEXT } from "../../rewards/sync";
import { go } from "../../router";
import { toast } from "../../ui";
import { Banner, EmptyState } from "../common";
import { IconCheck, IconLock, IconTrophy } from "../icons";
import { LoadFail, PointsChip, Pill, Progress } from "./parts";

function Tabs({ on }: { on: "quests" | "achievements" }) {
  return (
    <div class="segmented rw-tabs" role="tablist" aria-label="任務與成就">
      <button class={on === "quests" ? "on" : ""} role="tab" aria-selected={on === "quests"} onClick={() => go("/quests", true)} data-testid="tab-quests">
        每日任務
      </button>
      <button class={on === "achievements" ? "on" : ""} role="tab" aria-selected={on === "achievements"} onClick={() => go("/achievements", true)} data-testid="tab-achievements">
        成就
      </button>
    </div>
  );
}

function QuestCard({ q, busy, onClaim }: { q: QuestStatus; busy: boolean; onClaim(q: QuestStatus): void }) {
  return (
    <li class={`card quest st-${q.state}`} data-testid="quest" data-quest={q.def.id} data-day={q.dayKey} data-state={q.state}>
      <div class="quest-head">
        <h3>{q.def.title}</h3>
        <span class="reward-tag" data-testid="quest-reward">
          +{q.def.reward} 點
        </span>
      </div>
      <p class="quest-cond" data-testid="quest-cond">
        {q.def.condition}
      </p>
      <div class="quest-prog">
        <Progress value={q.progress} max={q.def.target} />
        <span class="prog-num" data-testid="quest-progress">
          {q.progress}/{q.def.target}
        </span>
      </div>
      <div class="quest-foot">
        {q.state === "claimed" ? (
          <button class="btn ghost block" disabled data-testid="quest-claimed">
            <IconCheck width={18} height={18} /> 已領取
          </button>
        ) : q.state === "claimable" ? (
          <button class="btn primary block" disabled={busy} onClick={() => onClaim(q)} data-testid="quest-claim">
            {busy ? "領取中…" : `領取 +${q.def.reward} 點`}
          </button>
        ) : q.state === "missed" ? (
          <button class="btn ghost block" disabled data-testid="quest-missed">
            已過領取期限
          </button>
        ) : (
          <button class="btn ghost block" disabled data-testid="quest-inprogress">
            進行中
          </button>
        )}
      </div>
    </li>
  );
}

export function QuestsScreen() {
  const { snap, error, loading, reload } = useSnapshot();
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef(false); // 同步防連點（state 要等重繪才生效）

  async function claim(q: QuestStatus) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(`${q.dayKey}/${q.def.id}`);
    try {
      const r = await claimQuest(q.def.id, q.dayKey);
      toast(`領取成功：${q.def.title} +${q.def.reward} 點（餘額 ${r.balance}）`, "ok");
      for (const a of r.unlocked) {
        const def = ACHIEVEMENTS.find((x) => x.id === a.id);
        if (def) toast(`解鎖成就：${def.title}（+${a.reward} 點）`, "ok", 4500);
      }
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      busyRef.current = false;
      setBusy(null);
      notifyRewardsChanged();
    }
  }

  const yClaimable = snap?.yesterdayQuests.filter((q) => q.state === "claimable") ?? [];

  return (
    <section class="screen tab-screen" data-testid="screen-quests">
      <header class="topbar">
        <h1>任務</h1>
        <PointsChip balance={snap?.balance ?? null} />
      </header>
      <Tabs on="quests" />

      {error && <LoadFail message={error} onRetry={reload} />}
      {loading && !snap && !error && <p class="loading" data-testid="rewards-loading">載入中…</p>}

      {snap && (
        <div class="rw-body">
          {snap.clockSkewWarn && (
            <Banner kind="warn" testid="clock-warn">
              偵測到裝置時間被調回。為避免任務重複開放，任務與活動一律以「曾經見過的最晚時間」為準。
            </Banner>
          )}

          <div class="reset-line" data-testid="reset-line">
            <strong>今日任務</strong>
            <span>
              {formatTaipeiDate(snap.now)} · 每天 00:00（{RULES.tzLabel}）重置，還有{" "}
              <span data-testid="reset-countdown">{formatCountdown(snap.resetAt - snap.now)}</span>
            </span>
          </div>

          {snap.todayNotCounted.length > 0 && (
            <Banner kind="info" testid="not-counted">
              今天有收藏不計入任務：
              {snap.todayNotCounted.map((n) => `${INVALID_TEXT[n.reason]}（${n.count} 筆）`).join("；")}
            </Banner>
          )}

          <ul class="quest-list" data-testid="quest-list">
            {snap.todayQuests.map((q) => (
              <QuestCard key={q.def.id} q={q} busy={busy === `${q.dayKey}/${q.def.id}`} onClaim={claim} />
            ))}
          </ul>

          {yClaimable.length > 0 && (
            <>
              <div class="reset-line" data-testid="yesterday-head">
                <strong>昨天還沒領的獎勵</strong>
                <span>今天 24:00 前可領，過了就作廢</span>
              </div>
              <ul class="quest-list" data-testid="yesterday-list">
                {yClaimable.map((q) => (
                  <QuestCard key={`${q.dayKey}${q.def.id}`} q={q} busy={busy === `${q.dayKey}/${q.def.id}`} onClaim={claim} />
                ))}
              </ul>
            </>
          )}

          {snap.stats.validTotal === 0 && snap.eventCount === 0 && (
            <EmptyState title="還沒有探索紀錄" body="新增第一道美食，就會開始累積任務進度。" action={{ label: "新增美食", onClick: () => go("/add") }} />
          )}

          <details class="rules" data-testid="quest-rules">
            <summary>計入規則</summary>
            <ul>
              <li>只有「有效收藏」才會計入：去背成功、不是重複的照片、同一地點同名食物一天只算一次，每天最多計入 {RULES.valid.dailyValidCap} 筆。</li>
              <li>只是開啟頁面、重複送出相同資料，都不會增加進度。</li>
              <li>「新名稱」是用你輸入的名稱判斷（App 無法從照片辨識是什麼菜），名稱以外觀相同視為同名。</li>
              <li>「不同地點」需要 GPS（精度 ≤{RULES.place.gpsMaxAccuracyM} 公尺），兩點相距 ≥{RULES.place.distinctMinDistanceM} 公尺；手動選點不計。</li>
              <li>刪除收藏不會收回已領的點數與成就，也不會讓同一張照片重新計算。</li>
              <li>每天以{RULES.tzLabel}換日，與手機時區無關；昨天完成沒領的任務，到今天結束前還可以領。</li>
              <li>資料只存在這台裝置。這是示範系統：正式版的點數與獎勵必須由後端驗證。</li>
            </ul>
          </details>
        </div>
      )}
    </section>
  );
}

export function AchievementsScreen() {
  const { snap, error, loading, reload } = useSnapshot();
  const [filter, setFilter] = useState<"all" | "unlocked" | "locked">("all");
  const list = (snap?.achievements ?? []).filter((a) => (filter === "all" ? true : filter === "unlocked" ? a.unlocked : !a.unlocked));
  const done = snap?.achievements.filter((a) => a.unlocked).length ?? 0;

  return (
    <section class="screen tab-screen" data-testid="screen-achievements">
      <header class="topbar">
        <h1>任務</h1>
        <PointsChip balance={snap?.balance ?? null} />
      </header>
      <Tabs on="achievements" />

      {error && <LoadFail message={error} onRetry={reload} />}
      {loading && !snap && !error && <p class="loading" data-testid="rewards-loading">載入中…</p>}

      {snap && (
        <div class="rw-body">
          <div class="reset-line">
            <strong>成就收藏</strong>
            <span data-testid="ach-summary">
              已解鎖 {done}/{snap.achievements.length}
            </span>
          </div>
          <div class="sortbar" role="group" aria-label="篩選">
            {(["all", "unlocked", "locked"] as const).map((k) => (
              <button key={k} class={filter === k ? "on" : ""} onClick={() => setFilter(k)} data-testid={`ach-filter-${k}`}>
                {k === "all" ? "全部" : k === "unlocked" ? "已解鎖" : "未解鎖"}
              </button>
            ))}
          </div>
          {list.length === 0 && <p class="muted-text center" data-testid="ach-empty">這個分類沒有成就</p>}
          <ul class="ach-list" data-testid="ach-list">
            {list.map((a) => (
              <li key={a.def.id} class={`card ach ${a.unlocked ? "unlocked" : "locked"}`} data-testid="ach" data-ach={a.def.id} data-unlocked={a.unlocked}>
                <div class="ach-icon" aria-hidden="true">
                  {a.unlocked ? <IconTrophy width={26} height={26} /> : <IconLock width={24} height={24} />}
                </div>
                <div class="ach-main">
                  <div class="quest-head">
                    <h3>{a.def.title}</h3>
                    <Pill tone="muted">{a.def.group}</Pill>
                  </div>
                  <p class="quest-cond">{a.def.desc}</p>
                  <p class="ach-cond">解鎖條件：{a.def.condition}</p>
                  <div class="quest-prog">
                    <Progress value={a.progress} max={a.def.target} />
                    <span class="prog-num" data-testid="ach-progress">
                      {a.progress}/{a.def.target}
                    </span>
                  </div>
                  <p class="ach-reward">
                    {a.unlocked ? `已解鎖 · ${formatTaipei(a.unlockedAt!)} · 已獲得 +${a.def.reward} 點` : `解鎖獎勵 +${a.def.reward} 點`}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

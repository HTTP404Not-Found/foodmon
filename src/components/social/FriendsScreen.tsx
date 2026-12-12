import { useState } from "preact/hooks";
import { go } from "../../router";
import { decodeInvite, extractInviteCode } from "../../social/identity";
import {
  addFriendFromInvite,
  personById,
  removeDemoFriends,
  removeFriend,
  restoreDemoFriends,
  simulateDemoComment,
  simulateDemoSticker,
  useSocial,
  type AddFriendResult,
} from "../../social/store";
import type { Friend } from "../../social/types";
import { toast } from "../../ui";
import { Banner, ConfirmDialog } from "../common";
import { IconBack, IconChevronRight, IconQr, IconUserPlus } from "../icons";
import { Avatar, DemoBadge, errText } from "./parts";

/** 朋友列表（#/friends）：加朋友、看圖鑑、移除；示範工具 */
export function FriendsScreen() {
  const s = useSocial();
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState<Friend | "demo" | null>(null);

  async function add() {
    setErr("");
    try {
      const r: AddFriendResult = await addFriendFromInvite(code);
      setCode("");
      toast(r.status === "added" ? `已加入 ${r.friend.name}` : `${r.friend.name} 已經是你的朋友`, "ok");
    } catch (e) {
      setErr(errText(e));
    }
  }
  // 貼上時先預覽是誰（不合法就不顯示）
  let previewName = "";
  try {
    if (code.trim()) previewName = decodeInvite(extractInviteCode(code)).name;
  } catch {
    /* 送出時才顯示錯誤 */
  }

  async function doRemove() {
    const c = confirm;
    setConfirm(null);
    try {
      if (c === "demo") {
        await removeDemoFriends();
        toast("已移除所有示範朋友", "ok");
      } else if (c) {
        await removeFriend(c.id);
        toast(`已移除 ${c.name}`, "ok");
      }
    } catch (e) {
      toast(errText(e), "error");
    }
  }

  const demoCount = s.friends.filter((f) => f.source === "demo").length;

  return (
    <section class="screen sub-screen" data-testid="screen-friends">
      <header class="topbar">
        <button class="round-btn small" onClick={() => (history.length > 1 ? history.back() : go("/map"))} aria-label="返回" data-testid="friends-back">
          <IconBack />
        </button>
        <h1>朋友</h1>
        <button class="round-btn small" onClick={() => go("/me")} aria-label="我的 QR Code 與邀請連結" data-testid="friends-to-me">
          <IconQr />
        </button>
      </header>
      <div class="rw-body">
        {s.error && <Banner kind="error">交友功能暫時無法使用：{s.error}</Banner>}

        <div class="card add-friend" data-testid="add-friend">
          <h3>
            <IconUserPlus width={20} height={20} /> 加朋友
          </h3>
          <p class="muted-text small">請朋友在 {"「我的檔案」"} 分享邀請連結給你，貼在這裡；或用手機相機掃他的 QR Code。</p>
          <div class="inline-add">
            <input
              type="text"
              value={code}
              placeholder="貼上邀請連結"
              aria-label="朋友的邀請連結"
              onInput={(e) => {
                setCode((e.currentTarget as HTMLInputElement).value);
                setErr("");
              }}
              onKeyDown={(e) => e.key === "Enter" && code.trim() && add()}
              data-testid="add-friend-input"
            />
            <button class="btn primary small" onClick={add} disabled={!code.trim()} data-testid="add-friend-submit">
              加入
            </button>
          </div>
          {previewName && !err && <p class="small ok-text">邀請人：{previewName}</p>}
          {err && (
            <p class="field-error" data-testid="add-friend-error">
              {err}
            </p>
          )}
          <button class="btn link" onClick={() => go("/me")}>
            分享我的邀請連結 →
          </button>
        </div>

        <h3 class="sec-title">我的朋友（{s.friends.length}）</h3>
        {s.ready && s.friends.length === 0 && <p class="muted-text">還沒有朋友。分享你的邀請連結，或在下方加回示範朋友試玩看看。</p>}
        <ul class="friend-list" data-testid="friend-list">
          {s.friends.map((f) => {
            const p = personById(f.id, s);
            const n = s.foods.filter((x) => x.ownerId === f.id).length;
            return (
              <li key={f.id} class="friend-row" data-testid="friend-row" data-id={f.id} data-source={f.source}>
                <button class="friend-main" onClick={() => go(`/friend/${f.id}`)} data-testid="friend-open">
                  <Avatar person={p} size={46} />
                  <span class="friend-text">
                    <span class="friend-name">
                      <b>{f.name}</b>
                      {f.source === "demo" && <DemoBadge />}
                    </span>
                    <span class="muted-text small">
                      @{f.handle}・{f.source === "invite" ? "收藏要接上伺服器才看得到" : `${n} 道收藏`}
                    </span>
                  </span>
                  <IconChevronRight />
                </button>
                <button class="btn link danger-link" onClick={() => setConfirm(f)} data-testid="friend-remove">
                  移除
                </button>
              </li>
            );
          })}
        </ul>

        <details class="rules demo-tools" data-testid="social-demo-tools">
          <summary>示範工具（沒有伺服器時用來試玩）</summary>
          <p class="muted-text small">示範朋友是虛構的；下面的「模擬」會用示範朋友的身分，在你的收藏留言或在你的圖鑑貼貼圖，讓你看看朋友互動時的樣子。</p>
          <div class="demo-tool-btns">
            {demoCount > 0 ? (
              <button class="btn ghost small" onClick={() => setConfirm("demo")} data-testid="demo-remove">
                移除示範朋友
              </button>
            ) : null}
            <button
              class="btn ghost small"
              onClick={async () => {
                try {
                  await restoreDemoFriends();
                  toast("已加回示範朋友", "ok");
                } catch (e) {
                  toast(errText(e), "error");
                }
              }}
              data-testid="demo-restore"
            >
              {demoCount > 0 ? "重設示範朋友" : "加回示範朋友"}
            </button>
            <button
              class="btn ghost small"
              onClick={async () => {
                try {
                  const r = await simulateDemoComment();
                  toast(`${r.friend.name}（示範）在「${r.food.name}」留言了`, "ok");
                } catch (e) {
                  toast(errText(e), "error");
                }
              }}
              data-testid="demo-sim-comment"
            >
              模擬朋友留言
            </button>
            <button
              class="btn ghost small"
              onClick={async () => {
                try {
                  const f = await simulateDemoSticker();
                  toast(`${f.name}（示範）在你的圖鑑第 1 頁貼了貼圖`, "ok");
                } catch (e) {
                  toast(errText(e), "error");
                }
              }}
              data-testid="demo-sim-sticker"
            >
              模擬朋友貼貼圖
            </button>
          </div>
        </details>
      </div>

      {confirm && (
        <ConfirmDialog
          title={confirm === "demo" ? "移除所有示範朋友？" : `移除 ${confirm.name}？`}
          body={
            confirm === "demo"
              ? "示範朋友的收藏、留言和塗鴉都會從這支手機移除。之後可以在示範工具加回來。"
              : "他的收藏、他留的留言與塗鴉，都會從這支手機移除。"
          }
          confirmLabel="移除"
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={doRemove}
        />
      )}
    </section>
  );
}

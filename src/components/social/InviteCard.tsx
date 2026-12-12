import { useState } from "preact/hooks";
import { go } from "../../router";
import { decodeInvite, type InviteInfo } from "../../social/identity";
import { addFriendFromInvite, useSocial } from "../../social/store";
import { toast } from "../../ui";
import { IconPlus } from "../icons";
import { Avatar, errText } from "./parts";
import { APP_NAME } from "./ProfileScreen";

/** 打開邀請連結（#/invite/<代碼>）時，疊在地圖上的「加為朋友／略過」卡片 */
export function InviteCard({ code, onClose }: { code: string; onClose(): void }) {
  const s = useSocial();
  const [busy, setBusy] = useState(false);
  let info: InviteInfo | null = null;
  let bad = "";
  try {
    info = decodeInvite(code);
  } catch (e) {
    bad = errText(e);
  }

  async function add() {
    if (!info || busy) return;
    setBusy(true);
    try {
      const r = await addFriendFromInvite(code);
      toast(r.status === "added" ? `已加入 ${r.friend.name}` : `${r.friend.name} 已經是你的朋友`, "ok");
      go(`/friend/${r.friend.id}`, true);
    } catch (e) {
      toast(errText(e), "error");
      setBusy(false);
    }
  }

  const isSelf = !!info && s.me?.id === info.id;
  const existing = info ? s.friends.find((f) => f.id === info!.id) : undefined;

  return (
    <div class="overlay invite-overlay" role="dialog" aria-modal="true" aria-label="朋友邀請" data-testid="invite-overlay">
      <div class="invite-pop">
        {!info ? (
          <>
            <h2>邀請連結無效</h2>
            <p class="muted-text" data-testid="invite-error">
              {bad}
            </p>
            <button class="btn primary block" onClick={onClose} data-testid="invite-dismiss">
              回到地圖
            </button>
          </>
        ) : (
          <>
            <Avatar person={{ name: info.name, color: info.color, photoUrl: null }} size={104} ring />
            <h2 class="invite-name" data-testid="invite-name">
              {info.name}
            </h2>
            <p class="muted-text small">@{info.handle}</p>
            {!s.ready ? (
              <p class="loading">載入中…</p>
            ) : s.error ? (
              <p class="bad-text small">交友功能暫時無法使用：{s.error}</p>
            ) : isSelf ? (
              <>
                <p class="invite-msg" data-testid="invite-self">
                  這是你自己的邀請連結，傳給朋友，讓他們加你吧！
                </p>
                <button class="btn primary block" onClick={() => go("/me", true)} data-testid="invite-to-me">
                  前往我的檔案
                </button>
              </>
            ) : existing ? (
              <>
                <p class="invite-msg" data-testid="invite-exists">
                  {existing.name} 已經是你的朋友
                </p>
                <button class="btn primary block" onClick={() => go(`/friend/${existing.id}`, true)} data-testid="invite-open-friend">
                  看 {existing.name} 的圖鑑
                </button>
              </>
            ) : (
              <>
                <p class="invite-msg">想在 {APP_NAME} 和你交朋友</p>
                <button class="btn add-friend-btn block" onClick={add} disabled={busy} data-testid="invite-accept">
                  <IconPlus width={20} height={20} /> 加為朋友
                </button>
                <p class="muted-text small invite-note">示範版：加入後要等接上伺服器，才看得到 {info.name} 的收藏。</p>
              </>
            )}
          </>
        )}
      </div>
      {info && (
        <button class="btn invite-dismiss" onClick={onClose} data-testid="invite-dismiss">
          略過
        </button>
      )}
    </div>
  );
}

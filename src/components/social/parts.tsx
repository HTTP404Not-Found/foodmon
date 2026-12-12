import { useEffect, useRef, useState } from "preact/hooks";
import { initialOf, SocialError } from "../../social/identity";
import { canComment, canDeleteComment } from "../../social/rules";
import { addComment, commentsFor, deleteComment, personById, useSocial, viewer, type Person } from "../../social/store";
import { COMMENT_MAX } from "../../social/types";
import { toast } from "../../ui";
import { IconSend, IconTrash } from "../icons";

/** 圓形頭像：有照片用照片，沒有就用名字第一個字＋底色 */
export function Avatar({ person, size = 40, ring }: { person: Pick<Person, "name" | "color" | "photoUrl">; size?: number; ring?: boolean }) {
  return (
    <span
      class={`avatar ${ring ? "ring" : ""}`}
      style={{ width: `${size}px`, height: `${size}px`, background: person.color, fontSize: `${Math.round(size * 0.44)}px` }}
      aria-hidden="true"
      data-testid="avatar"
    >
      {person.photoUrl ? <img src={person.photoUrl} alt="" draggable={false} /> : initialOf(person.name)}
    </span>
  );
}

export function DemoBadge() {
  return (
    <span class="demo-badge" title="示範用的虛構朋友" data-testid="demo-badge">
      示範
    </span>
  );
}

export function timeAgo(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.floor((now - ms) / 1000));
  if (s < 60) return "剛剛";
  if (s < 3600) return `${Math.floor(s / 60)} 分鐘前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小時前`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} 天前`;
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function errText(e: unknown): string {
  if (e instanceof SocialError) return e.message;
  return `發生錯誤：${(e as Error)?.message ?? e}`;
}

/**
 * 收藏旁邊的留言串（我的收藏、朋友的收藏共用）。
 * limit：只顯示最新幾則（地圖上的收藏卡片用），其餘用「看全部」連到詳情頁。
 */
export function CommentThread({ ownerId, foodId, limit, onMore, autoFocus }: { ownerId: string; foodId: string; limit?: number; onMore?(): void; autoFocus?: boolean }) {
  const s = useSocial();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  if (!s.ready) return <p class="loading small">留言載入中…</p>;
  if (s.error) return <p class="muted-text small">留言暫時無法使用：{s.error}</p>;

  const v = viewer();
  const all = commentsFor(ownerId, foodId, s.comments);
  const shown = limit ? all.slice(-limit) : all;
  const allowed = canComment(v, ownerId);
  const left = COMMENT_MAX - [...text].length;

  async function send() {
    if (busy) return;
    setBusy(true);
    try {
      await addComment(ownerId, foodId, text);
      setText("");
    } catch (e) {
      toast(errText(e), "error");
    }
    setBusy(false);
  }
  async function del(id: string) {
    try {
      await deleteComment(id);
      toast("已刪除留言", "ok");
    } catch (e) {
      toast(errText(e), "error");
    }
  }

  return (
    <div class="comments" data-testid="comments" data-count={all.length}>
      <h3 class="comments-title">
        留言 <span class="count-pill">{all.length}</span>
      </h3>
      {all.length === 0 && <p class="muted-text small comments-empty">還沒有留言，留下第一句吧！</p>}
      {limit && all.length > shown.length && onMore && (
        <button class="btn link small-link" onClick={onMore} data-testid="comments-more">
          看全部 {all.length} 則留言
        </button>
      )}
      <ul class="comment-list">
        {shown.map((c) => {
          const p = personById(c.authorId, s);
          return (
            <li key={c.id} class={`comment ${p.isMe ? "mine" : ""}`} data-testid="comment" data-author={c.authorId}>
              <Avatar person={p} size={32} />
              <div class="comment-body">
                <div class="comment-head">
                  <b>{p.isMe ? "我" : p.name}</b>
                  {p.isDemo && <DemoBadge />}
                  <time>{timeAgo(c.createdAt)}</time>
                </div>
                <p class="comment-text" data-testid="comment-text">
                  {c.text}
                </p>
              </div>
              {canDeleteComment(v, c) && (
                <button class="icon-btn" aria-label="刪除這則留言" onClick={() => del(c.id)} data-testid="comment-delete">
                  <IconTrash width={16} height={16} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {allowed ? (
        <div class="comment-form">
          <textarea
            ref={inputRef}
            rows={1}
            value={text}
            maxLength={COMMENT_MAX * 2}
            placeholder="留言…"
            aria-label="輸入留言"
            onInput={(e) => setText((e.currentTarget as HTMLTextAreaElement).value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
            data-testid="comment-input"
          />
          <button class="send-btn" onClick={send} disabled={busy || !text.trim() || left < 0} aria-label="送出留言" data-testid="comment-send">
            <IconSend width={20} height={20} />
          </button>
        </div>
      ) : (
        <p class="muted-text small">只有朋友可以留言。</p>
      )}
      {left < 20 && <p class={`small ${left < 0 ? "bad-text" : "muted-text"}`}>還可以輸入 {left} 字</p>}
    </div>
  );
}

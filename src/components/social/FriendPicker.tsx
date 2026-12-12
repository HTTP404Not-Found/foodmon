import { useEffect, useRef, useState } from "preact/hooks";
import { go } from "../../router";
import { personById, useSocial } from "../../social/store";
import { useFoods } from "../../store";
import { IconChevronDown, IconChevronRight, IconUserPlus, IconUsers } from "../icons";
import { Avatar, DemoBadge } from "./parts";

/** 地圖要顯示誰的收藏：me＝我、all＝所有朋友、其他＝某位朋友的 id */
export type MapView = "me" | "all" | string;

export function viewLabel(view: MapView, s: ReturnType<typeof useSocial>): string {
  if (view === "me") return "我的美食";
  if (view === "all") return "所有朋友";
  return s.friends.find((f) => f.id === view)?.name ?? "我的美食";
}

/** 地圖頂部的「朋友」下拉選單（參考 Locket 的 All Friends 選單） */
export function FriendPicker({ view, onChange }: { view: MapView; onChange(v: MapView): void }) {
  const s = useSocial();
  const { foods } = useFoods();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const pick = (v: MapView) => {
    setOpen(false);
    onChange(v);
  };
  const me = s.me ? personById(s.me.id, s) : null;
  const friendCount = (id: string) => s.foods.filter((f) => f.ownerId === id).length;
  const cur = view !== "me" && view !== "all" ? personById(view, s) : null;

  return (
    <div class="friend-picker" ref={rootRef}>
      <button class="picker-pill" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open} data-testid="friend-picker" data-view={view}>
        {cur ? <Avatar person={cur} size={24} /> : <IconUsers width={18} height={18} />}
        <span class="picker-label" data-testid="friend-picker-label">
          {viewLabel(view, s)}
        </span>
        <IconChevronDown width={18} height={18} class={open ? "flip" : ""} />
      </button>
      {open && (
        <div class="picker-menu" role="listbox" aria-label="選擇要看誰的收藏" data-testid="friend-menu">
          <button role="option" aria-selected={view === "me"} class={`picker-row ${view === "me" ? "on" : ""}`} onClick={() => pick("me")} data-testid="pick-me">
            {me ? <Avatar person={me} size={38} /> : <span class="avatar" />}
            <span class="picker-row-text">
              <b>我的美食</b>
              <small>{foods.length} 道</small>
            </span>
          </button>
          <button role="option" aria-selected={view === "all"} class={`picker-row ${view === "all" ? "on" : ""}`} onClick={() => pick("all")} data-testid="pick-all">
            <span class="avatar group-av">
              <IconUsers width={20} height={20} />
            </span>
            <span class="picker-row-text">
              <b>所有朋友</b>
              <small>{s.friends.length} 位朋友・{s.foods.length} 道</small>
            </span>
          </button>
          {s.friends.map((f) => {
            const p = personById(f.id, s);
            return (
              <div key={f.id} class={`picker-row friend ${view === f.id ? "on" : ""}`}>
                <button role="option" aria-selected={view === f.id} class="picker-row-main" onClick={() => pick(f.id)} data-testid="pick-friend" data-id={f.id}>
                  <Avatar person={p} size={38} />
                  <span class="picker-row-text">
                    <b>
                      {f.name} {f.source === "demo" && <DemoBadge />}
                    </b>
                    <small>{f.source === "invite" ? "要接上伺服器才看得到" : `${friendCount(f.id)} 道`}</small>
                  </span>
                </button>
                <button class="picker-album" onClick={() => go(`/friend/${f.id}`)} aria-label={`看 ${f.name} 的圖鑑`} data-testid="pick-friend-album">
                  圖鑑
                  <IconChevronRight width={16} height={16} />
                </button>
              </div>
            );
          })}
          <button class="picker-row add" onClick={() => go("/friends")} data-testid="pick-add-friend">
            <span class="avatar group-av">
              <IconUserPlus width={20} height={20} />
            </span>
            <span class="picker-row-text">
              <b>加朋友／管理朋友</b>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

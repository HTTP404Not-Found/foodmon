import { createPortal } from "preact/compat";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { cutoutUrl, getFoodById, useFoods } from "../../store";
import { fromHandle, pathD, simplify, stickerBox, stickerHandle, stickerHit, strokeHit, toNormalized, toPixels, type Pt } from "../../social/doodle";
import { canDecorate, canMoveDecor, canRemoveDecor } from "../../social/rules";
import { BUILTIN_STICKERS, builtinStickerUrl } from "../../social/stickers";
import { addSticker, addStroke, decorFor, friendFoodUrl, getSocial, moveSticker, personById, removeDecor, useSocial, viewer } from "../../social/store";
import { PEN_COLORS, type Decoration, type StickerData, type StickerRef } from "../../social/types";
import { toast } from "../../ui";
import { IconCheck, IconClose, IconEraser, IconHand, IconMarker, IconPen, IconSticker, IconUndo } from "../icons";
import { errText } from "./parts";

type Tool = "pen" | "marker" | "eraser" | "move";
const WIDTHS = [
  { id: "s", label: "細", w: 0.008 },
  { id: "m", label: "中", w: 0.014 },
  { id: "l", label: "粗", w: 0.026 },
] as const;
const ERASER_R = 12;
const HANDLE_R = 16;

/** 解析貼圖圖片：內建貼圖 → SVG；美食貼圖 → 我的去背圖或朋友分享的圖（已刪除則回傳 null） */
function stickerUrl(ref: StickerRef): string | null {
  if (ref.type === "builtin") return builtinStickerUrl(ref.key);
  const s = getSocial();
  if (s.me && ref.ownerId === s.me.id) {
    const f = getFoodById(ref.foodId);
    return f ? cutoutUrl(f) : null;
  }
  const ff = s.foods.find((x) => x.ownerId === ref.ownerId && x.id === ref.foodId);
  return ff ? friendFoodUrl(ff) : null;
}

interface Props {
  surface: string;
  ownerId: string;
  editing: boolean;
  onDone(): void;
  testid?: string;
}

/**
 * 塗鴉層：疊在圖鑑書頁或詳情頁圖片上面。
 * 平常只顯示（不攔截點擊）；editing 時整層可以畫，並在畫面底部顯示工具列。
 * 每畫完一筆／貼一張就立刻存檔（不用另外按儲存）。
 */
export function DecorLayer({ surface, ownerId, editing, onDone, testid = "decor-layer" }: Props) {
  const s = useSocial();
  useFoods(); // 美食貼圖的圖片換了（重新去背）要跟著更新
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ W: 0, H: 0 });

  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState<string>(PEN_COLORS[1]);
  const [widthId, setWidthId] = useState<(typeof WIDTHS)[number]["id"]>("m");
  const [live, setLive] = useState<Pt[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [, setPreviewState] = useState<{ id: string; data: StickerData } | null>(null);
  const previewRef = useRef<{ id: string; data: StickerData } | null>(null);
  const setPreview = (next: { id: string; data: StickerData } | null) => {
    previewRef.current = next;
    setPreviewState(next);
  };
  const [erasing, setErasingState] = useState<Set<string>>(new Set());
  const erasingRef = useRef<Set<string>>(new Set());
  const setErasing = (next: Set<string>) => {
    erasingRef.current = next;
    setErasingState(next);
  };
  const [picker, setPicker] = useState(false);
  const undoStack = useRef<string[]>([]);
  const gesture = useRef<{ pid: number; kind: "draw" | "erase" | "move" | "handle"; pts?: Pt[]; start?: Pt; orig?: StickerData; id?: string } | null>(null);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setSize({ W: el.clientWidth, H: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 離開編輯時清掉暫存狀態
  useEffect(() => {
    if (!editing) {
      setSelected(null);
      setPreview(null);
      setLive(null);
      setPicker(false);
      setErasing(new Set());
      undoStack.current = [];
    }
  }, [editing]);

  const items = useMemo(() => decorFor(surface, s.decor), [surface, s.decor]);
  const { W, H } = size;
  const v = viewer();
  const allowed = !!s.me && canDecorate(v, ownerId);
  const strokeW = WIDTHS.find((x) => x.id === widthId)!.w;

  const local = (e: PointerEvent): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const dataOf = (d: Decoration): StickerData | null => (d.kind !== "sticker" ? null : previewRef.current?.id === d.id ? previewRef.current.data : d.data);

  function hitSticker(p: Pt, onlyMovable: boolean): Decoration | null {
    for (let i = items.length - 1; i >= 0; i--) {
      const d = items[i];
      if (d.kind !== "sticker") continue;
      if (onlyMovable && !canMoveDecor(v, d)) continue;
      if (stickerHit(p, dataOf(d)!, W, H, 6)) return d;
    }
    return null;
  }

  function eraseAt(p: Pt) {
    const hits: string[] = [];
    for (const d of items) {
      if (erasingRef.current.has(d.id) || !canRemoveDecor(v, d)) continue;
      const hit = d.kind === "stroke" ? strokeHit(p, d.data, W, H, ERASER_R) : stickerHit(p, d.data, W, H, 2);
      if (hit) hits.push(d.id);
    }
    if (hits.length) setErasing(new Set([...erasingRef.current, ...hits]));
  }

  function onDown(e: PointerEvent) {
    if (!editing || !allowed || gesture.current || !W || !H) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    svgRef.current?.setPointerCapture?.(e.pointerId);
    const p = local(e);
    if (tool === "pen" || tool === "marker") {
      gesture.current = { pid: e.pointerId, kind: "draw", pts: [p] };
      setLive([p]);
      setSelected(null);
    } else if (tool === "eraser") {
      gesture.current = { pid: e.pointerId, kind: "erase" };
      eraseAt(p);
    } else {
      const sel = selected ? items.find((d) => d.id === selected) : undefined;
      if (sel && sel.kind === "sticker") {
        const hd = stickerHandle(dataOf(sel)!, W, H);
        if (Math.hypot(p.x - hd.x, p.y - hd.y) <= HANDLE_R + 6) {
          gesture.current = { pid: e.pointerId, kind: "handle", start: p, orig: dataOf(sel)!, id: sel.id };
          return;
        }
      }
      const hit = hitSticker(p, true);
      if (hit && hit.kind === "sticker") {
        setSelected(hit.id);
        gesture.current = { pid: e.pointerId, kind: "move", start: p, orig: hit.data, id: hit.id };
      } else {
        setSelected(null);
        if (hitSticker(p, false)) toast("只能移動自己貼的貼圖", "info", 2200);
      }
    }
  }

  function onMove(e: PointerEvent) {
    const g = gesture.current;
    if (!g || g.pid !== e.pointerId) return;
    e.preventDefault();
    const evs = (e as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] }).getCoalescedEvents?.() ?? [];
    const ps = (evs.length ? evs : [e]).map(local);
    if (g.kind === "draw") {
      g.pts!.push(...ps);
      setLive([...g.pts!]);
    } else if (g.kind === "erase") {
      ps.forEach(eraseAt);
    } else if (g.kind === "move") {
      const p = ps[ps.length - 1];
      const dx = (p.x - g.start!.x) / W;
      const dy = (p.y - g.start!.y) / H;
      setPreview({ id: g.id!, data: { ...g.orig!, x: Math.min(1, Math.max(0, g.orig!.x + dx)), y: Math.min(1, Math.max(0, g.orig!.y + dy)) } });
    } else if (g.kind === "handle") {
      const p = ps[ps.length - 1];
      const r = fromHandle(g.orig!, p, W, H);
      setPreview({ id: g.id!, data: { ...g.orig!, size: Math.min(0.7, Math.max(0.06, r.size)), rot: r.rot } });
    }
  }

  async function onUp(e: PointerEvent) {
    const g = gesture.current;
    if (!g || g.pid !== e.pointerId) return;
    gesture.current = null;
    try {
      if (g.kind === "draw") {
        const pts = simplify(g.pts!, 2);
        setLive(null);
        const d = await addStroke(surface, { tool: tool === "marker" ? "marker" : "pen", color, width: tool === "marker" ? strokeW * 2.2 : strokeW, pts: toNormalized(pts, W, H).slice(0, 2000) });
        undoStack.current.push(d.id);
      } else if (g.kind === "erase") {
        const ids = [...erasingRef.current];
        setErasing(new Set());
        if (ids.length) await removeDecor(ids);
      } else if ((g.kind === "move" || g.kind === "handle") && previewRef.current && previewRef.current.id === g.id) {
        const p = previewRef.current.data;
        await moveSticker(g.id!, { x: p.x, y: p.y, size: p.size, rot: p.rot });
        setPreview(null);
      }
    } catch (err) {
      setPreview(null);
      setLive(null);
      toast(errText(err), "error");
    }
  }

  async function addFromPicker(ref: StickerRef) {
    setPicker(false);
    try {
      const d = await addSticker(surface, { ref, x: 0.5, y: 0.42, size: 0.26, rot: Math.round(Math.random() * 16 - 8) });
      undoStack.current.push(d.id);
      setTool("move");
      setSelected(d.id);
    } catch (e) {
      toast(errText(e), "error");
    }
  }

  async function undo() {
    const id = undoStack.current.pop();
    if (!id) return toast("沒有可以復原的步驟", "info", 1800);
    try {
      await removeDecor([id]);
      if (selected === id) setSelected(null);
    } catch (e) {
      toast(errText(e), "error");
    }
  }

  async function deleteSelected() {
    if (!selected) return;
    try {
      await removeDecor([selected]);
      setSelected(null);
    } catch (e) {
      toast(errText(e), "error");
    }
  }

  const selDecor = selected ? items.find((d) => d.id === selected) : undefined;
  const selData = selDecor && selDecor.kind === "sticker" ? dataOf(selDecor) : null;

  return (
    <div
      ref={wrapRef}
      class={`decor-layer ${editing ? "editing" : ""} tool-${tool}`}
      data-testid={testid}
      data-surface={surface}
      data-count={items.length}
      data-editing={editing ? "1" : "0"}
    >
      {W > 0 && H > 0 && (
        <svg
          ref={svgRef}
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          aria-hidden={editing ? undefined : "true"}
          role={editing ? "application" : undefined}
          aria-label={editing ? "塗鴉畫布" : undefined}
        >
          <defs>
            <filter id="yc-outline" x="-20%" y="-20%" width="140%" height="140%">
              <feMorphology in="SourceAlpha" operator="dilate" radius="2.5" result="d" />
              <feFlood flood-color="#fff" />
              <feComposite in2="d" operator="in" result="w" />
              <feDropShadow in="w" dx="0" dy="2" stdDeviation="2" flood-color="#46280a" flood-opacity=".28" result="ws" />
              <feMerge>
                <feMergeNode in="ws" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          {items.map((d) => {
            const fade = erasing.has(d.id) ? 0.2 : 1;
            if (d.kind === "stroke") {
              return (
                <path
                  key={d.id}
                  d={pathD(toPixels(d.data.pts, W, H))}
                  fill="none"
                  stroke={d.data.color}
                  stroke-width={Math.max(1, d.data.width * W)}
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  opacity={(d.data.tool === "marker" ? 0.45 : 1) * fade}
                  data-testid="decor-stroke"
                  data-author={d.authorId}
                />
              );
            }
            const data = dataOf(d)!;
            const url = stickerUrl(data.ref);
            if (!url) return null;
            const { cx, cy, side } = stickerBox(data, W, H);
            return (
              <g key={d.id} transform={`translate(${cx} ${cy}) rotate(${data.rot})`} opacity={fade} data-testid="decor-sticker" data-author={d.authorId} data-key={data.ref.type === "builtin" ? data.ref.key : "food"}>
                <image href={url} x={-side / 2} y={-side / 2} width={side} height={side} preserveAspectRatio="xMidYMid meet" filter={data.ref.type === "food" ? "url(#yc-outline)" : undefined} />
              </g>
            );
          })}
          {live && (
            <path
              d={pathD(live)}
              fill="none"
              stroke={color}
              stroke-width={Math.max(1, (tool === "marker" ? strokeW * 2.2 : strokeW) * W)}
              stroke-linecap="round"
              stroke-linejoin="round"
              opacity={tool === "marker" ? 0.45 : 1}
            />
          )}
          {editing && selData && (
            <g data-testid="decor-selection">
              <g transform={`translate(${selData.x * W} ${selData.y * H}) rotate(${selData.rot})`}>
                <rect x={(-selData.size * W) / 2 - 4} y={(-selData.size * W) / 2 - 4} width={selData.size * W + 8} height={selData.size * W + 8} fill="none" stroke="#1a6079" stroke-width="2" stroke-dasharray="6 4" rx="6" />
              </g>
              {(() => {
                const hd = stickerHandle(selData, W, H);
                return (
                  <g data-testid="decor-handle">
                    <circle cx={hd.x} cy={hd.y} r={HANDLE_R / 1.4} fill="#1a6079" stroke="#fff" stroke-width="3" />
                    <path d={`M${hd.x - 5} ${hd.y + 2}a5 5 0 1 0 2-6`} fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" />
                  </g>
                );
              })()}
            </g>
          )}
        </svg>
      )}

      {editing &&
        createPortal(
          <div class="decor-toolbar" role="toolbar" aria-label="塗鴉工具" data-testid="decor-toolbar">
            {!allowed && <p class="decor-hint">只有朋友可以在這一頁塗鴉。</p>}
            <div class="decor-row decor-tools">
              <ToolBtn on={tool === "pen"} label="筆" testid="tool-pen" onClick={() => setTool("pen")}>
                <IconPen />
              </ToolBtn>
              <ToolBtn on={tool === "marker"} label="螢光筆" testid="tool-marker" onClick={() => setTool("marker")}>
                <IconMarker />
              </ToolBtn>
              <ToolBtn on={tool === "eraser"} label="橡皮擦" testid="tool-eraser" onClick={() => setTool("eraser")}>
                <IconEraser />
              </ToolBtn>
              <ToolBtn on={picker} label="貼圖" testid="tool-sticker" onClick={() => setPicker(true)}>
                <IconSticker />
              </ToolBtn>
              <ToolBtn on={tool === "move"} label="移動" testid="tool-move" onClick={() => setTool("move")}>
                <IconHand />
              </ToolBtn>
            </div>
            <div class="decor-row decor-sub">
              {(tool === "pen" || tool === "marker") && (
                <>
                  <div class="swatches" role="radiogroup" aria-label="顏色">
                    {PEN_COLORS.map((c) => (
                      <button key={c} role="radio" aria-checked={color === c} aria-label={`顏色 ${c}`} class={`swatch ${color === c ? "on" : ""}`} style={{ background: c }} onClick={() => setColor(c)} data-testid="pen-color" data-color={c} />
                    ))}
                  </div>
                  <div class="widths" role="radiogroup" aria-label="粗細">
                    {WIDTHS.map((w) => (
                      <button key={w.id} role="radio" aria-checked={widthId === w.id} class={`width-btn ${widthId === w.id ? "on" : ""}`} onClick={() => setWidthId(w.id)} aria-label={`粗細：${w.label}`} data-testid={`pen-width-${w.id}`}>
                        <i style={{ width: `${4 + WIDTHS.indexOf(w) * 4}px`, height: `${4 + WIDTHS.indexOf(w) * 4}px` }} />
                      </button>
                    ))}
                  </div>
                </>
              )}
              {tool === "eraser" && <p class="decor-hint">點或劃過要擦掉的筆畫、貼圖。可以擦自己畫的，以及朋友畫在你頁面上的。</p>}
              {tool === "move" &&
                (selData ? (
                  <div class="decor-sel-actions">
                    <span class="decor-hint">拖曳移動；拉右下角圓點可縮放旋轉</span>
                    <button class="btn danger-ghost small" onClick={deleteSelected} data-testid="decor-delete-selected">
                      刪除這張
                    </button>
                  </div>
                ) : (
                  <p class="decor-hint">點一下自己貼的貼圖來移動、縮放或旋轉。</p>
                ))}
            </div>
            <div class="decor-row decor-actions">
              <button class="btn ghost small" onClick={undo} data-testid="decor-undo">
                <IconUndo width={18} height={18} /> 復原
              </button>
              <AuthorsNote items={items} />
              <button class="btn primary small" onClick={onDone} data-testid="decor-done">
                <IconCheck width={18} height={18} /> 完成
              </button>
            </div>
          </div>,
          document.body,
        )}

      {editing && picker && createPortal(<StickerPicker onPick={addFromPicker} onClose={() => setPicker(false)} />, document.body)}
    </div>
  );
}

function ToolBtn(props: { on: boolean; label: string; testid: string; onClick(): void; children: preact.ComponentChildren }) {
  return (
    <button class={`tool-btn ${props.on ? "on" : ""}`} aria-pressed={props.on} onClick={props.onClick} data-testid={props.testid}>
      {props.children}
      <span>{props.label}</span>
    </button>
  );
}

/** 這一頁有哪些人畫過（讓頁面主人知道朋友在他頁面上畫了什麼） */
function AuthorsNote({ items }: { items: Decoration[] }) {
  const s = getSocial();
  const ids = [...new Set(items.map((d) => d.authorId))].filter((id) => id !== s.me?.id);
  if (!ids.length) return <span class="decor-authors" />;
  const names = ids.slice(0, 2).map((id) => personById(id).name);
  return (
    <span class="decor-authors" data-testid="decor-authors">
      這頁也有 {names.join("、")}
      {ids.length > 2 ? ` 等 ${ids.length} 人` : ""} 的塗鴉
    </span>
  );
}

function StickerPicker({ onPick, onClose }: { onPick(ref: StickerRef): void; onClose(): void }) {
  const { foods } = useFoods();
  const s = getSocial();
  const [tab, setTab] = useState<"builtin" | "food">("builtin");
  return (
    <div class="sheet-backdrop" onClick={onClose} data-testid="sticker-picker">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="選擇貼圖" onClick={(e) => e.stopPropagation()}>
        <div class="sheet-head">
          <div class="segmented" role="tablist">
            <button role="tab" class={tab === "builtin" ? "on" : ""} aria-selected={tab === "builtin"} onClick={() => setTab("builtin")} data-testid="picker-tab-builtin">
              貼圖
            </button>
            <button role="tab" class={tab === "food" ? "on" : ""} aria-selected={tab === "food"} onClick={() => setTab("food")} data-testid="picker-tab-food">
              我的美食
            </button>
          </div>
          <button class="icon-btn" onClick={onClose} aria-label="關閉">
            <IconClose />
          </button>
        </div>
        {tab === "builtin" ? (
          <div class="sticker-grid">
            {BUILTIN_STICKERS.map((st) => (
              <button key={st.key} class="sticker-cell" onClick={() => onPick({ type: "builtin", key: st.key })} aria-label={st.label} data-testid="picker-sticker" data-key={st.key}>
                <img src={builtinStickerUrl(st.key)!} alt="" draggable={false} />
              </button>
            ))}
          </div>
        ) : foods.length === 0 || !s.me ? (
          <p class="muted-text center sheet-empty">還沒有收藏。拍下美食後，就能把它當貼圖貼在任何一頁。</p>
        ) : (
          <div class="sticker-grid">
            {foods.slice(0, 60).map((f) => (
              <button key={f.id} class="sticker-cell" onClick={() => onPick({ type: "food", ownerId: s.me!.id, foodId: f.id })} aria-label={f.name} data-testid="picker-food" data-id={f.id}>
                <img class="sticker" src={cutoutUrl(f)} alt="" draggable={false} />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

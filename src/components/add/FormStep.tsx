import { useEffect, useMemo, useState } from "preact/hooks";
import { normalizeName, ValidationError } from "../../store";
import { CATEGORIES, NAME_MAX, NOTE_MAX, TAG_PRESETS, type Taste } from "../../types";
import { TasteChips } from "../album";
import { Sticker } from "../common";
import { IconBack, IconPlus } from "../icons";

export interface FormValues {
  name: string;
  category: string;
  tags: string[];
  note: string;
  /** 好不好吃（選填）；null＝先不評價 */
  taste: Taste | null;
}

interface Props {
  cutout: Blob;
  values: FormValues;
  onChange(v: FormValues): void;
  onBack(): void;
  onNext(): void;
}

export function FormStep({ cutout, values, onChange, onBack, onNext }: Props) {
  const url = useMemo(() => URL.createObjectURL(cutout), [cutout]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const [customTag, setCustomTag] = useState("");
  const [touched, setTouched] = useState(false);

  let nameError = "";
  try {
    normalizeName(values.name);
  } catch (e) {
    if (e instanceof ValidationError) nameError = e.message;
  }
  const valid = !nameError;

  const set = (patch: Partial<FormValues>) => onChange({ ...values, ...patch });
  const toggleTag = (t: string) =>
    set({ tags: values.tags.includes(t) ? values.tags.filter((x) => x !== t) : [...values.tags, t] });
  const addCustom = () => {
    const t = customTag.trim();
    if (t && !values.tags.includes(t)) set({ tags: [...values.tags, t] });
    setCustomTag("");
  };
  const submit = () => {
    setTouched(true);
    if (valid) onNext();
  };

  return (
    <section class="screen step-screen" data-testid="step-form">
      <header class="topbar">
        <button class="round-btn" onClick={onBack} aria-label="返回">
          <IconBack />
        </button>
        <h1>替它取個名字</h1>
        <span class="steps">3/5</span>
      </header>

      <div class="scroll">
        <div class="name-card" data-testid="name-preview">
          <Sticker src={url} alt="預覽" class="mid" />
          <span class="name-tag lg" data-testid="preview-name">
            {values.name.trim() || "未命名"}
          </span>
        </div>

        <label class="field">
          <span class="label">食物名稱 <em>必填</em></span>
          <input
            type="text"
            value={values.name}
            maxLength={NAME_MAX}
            placeholder="例如：巷口牛肉麵"
            autoComplete="off"
            onInput={(e) => set({ name: (e.currentTarget as HTMLInputElement).value })}
            onBlur={() => setTouched(true)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            aria-invalid={touched && !valid}
            data-testid="name-input"
          />
          {touched && nameError && (
            <span class="field-error" data-testid="name-error">
              {nameError}
            </span>
          )}
        </label>

        <div class="field">
          <span class="label">類別</span>
          <div class="chips" role="radiogroup" aria-label="類別">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                role="radio"
                aria-checked={values.category === c.id}
                class={`chip-btn ${values.category === c.id ? "on" : ""}`}
                onClick={() => set({ category: c.id })}
                data-testid={`cat-${c.id}`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        <div class="field">
          <span class="label" data-testid="form-taste-label">
            好不好吃 <em class="optional">選填</em>
          </span>
          <TasteChips value={values.taste} onChange={(taste) => set({ taste })} testidPrefix="form-taste" />
        </div>

        <div class="field">
          <span class="label">口味標籤</span>
          <div class="chips">
            {TAG_PRESETS.map((t) => (
              <button
                key={t}
                class={`chip-btn ${values.tags.includes(t) ? "on" : ""}`}
                aria-pressed={values.tags.includes(t)}
                onClick={() => toggleTag(t)}
              >
                {t}
              </button>
            ))}
            {values.tags
              .filter((t) => !(TAG_PRESETS as readonly string[]).includes(t))
              .map((t) => (
                <button key={t} class="chip-btn on" onClick={() => toggleTag(t)} aria-label={`移除標籤 ${t}`}>
                  {t} ×
                </button>
              ))}
          </div>
          <div class="inline-add">
            <input
              type="text"
              value={customTag}
              maxLength={12}
              placeholder="自訂標籤"
              onInput={(e) => setCustomTag((e.currentTarget as HTMLInputElement).value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addCustom())}
              aria-label="自訂標籤"
            />
            <button class="round-btn small" onClick={addCustom} aria-label="新增標籤">
              <IconPlus width={18} height={18} />
            </button>
          </div>
        </div>

        <label class="field">
          <span class="label">備註（選填）</span>
          <textarea
            rows={3}
            maxLength={NOTE_MAX}
            value={values.note}
            placeholder="口味、價格、值不值得再來…"
            onInput={(e) => set({ note: (e.currentTarget as HTMLTextAreaElement).value })}
            data-testid="note-input"
          />
        </label>
      </div>

      <div class="actions sticky">
        <button class="btn primary block" onClick={submit} disabled={!valid} data-testid="form-next">
          下一步：選擇位置
        </button>
      </div>
    </section>
  );
}

import { useState } from "preact/hooks";
import type { CutoutResult } from "../../bg";
import { DbError } from "../../db";
import { go } from "../../router";
import { addFood, ValidationError } from "../../store";
import type { FoodLocation } from "../../types";
import { ConfirmDialog } from "../common";
import { CameraStep } from "./CameraStep";
import { FormStep, type FormValues } from "./FormStep";
import { LocationStep } from "./LocationStep";
import { PreviewStep } from "./PreviewStep";
import { ProcessingView } from "./ProcessingView";

type Step = "camera" | "processing" | "preview" | "form" | "location";

interface Props {
  onClose(): void;
}

/**
 * 新增流程：拍照/選圖 → 本機去背 → 預覽 → 命名 → 位置 → 儲存。
 * 在按下「儲存」之前，所有資料只存在記憶體，不會寫入資料庫。
 */
export function AddFlow({ onClose }: Props) {
  const [step, setStep] = useState<Step>("camera");
  const [source, setSource] = useState<Blob | null>(null);
  const [cut, setCut] = useState<CutoutResult | null>(null);
  const [form, setForm] = useState<FormValues>({ name: "", category: "unsure", tags: [], note: "", taste: null });
  const [askLeave, setAskLeave] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  const requestClose = () => (step === "camera" ? onClose() : setAskLeave(true));

  async function save(loc: FoodLocation) {
    if (!cut || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      const rec = await addFood({
        name: form.name,
        category: form.category,
        tags: form.tags,
        note: form.note,
        ...(form.taste ? { taste: form.taste } : {}),
        cutout: cut.blob,
        cutoutW: cut.w,
        cutoutH: cut.h,
        original: cut.original,
        coverage: cut.coverage,
        location: loc,
      });
      // 盡量要求瀏覽器「持久儲存」，降低資料被系統清除的機率（不保證成功）
      navigator.storage?.persist?.().catch(() => {});
      go(`/map?focus=${rec.id}`, true);
    } catch (e) {
      setSaving(false);
      if (e instanceof ValidationError || e instanceof DbError) setSaveError(e.message);
      else setSaveError(`儲存失敗：${(e as Error)?.message ?? e}`);
    }
  }

  return (
    <div class="add-flow" data-testid="add-flow">
      {step === "camera" && (
        <CameraStep
          onClose={onClose}
          onCapture={(blob) => {
            setSource(blob);
            setCut(null);
            setStep("processing");
          }}
        />
      )}

      {step === "processing" && source && (
        <ProcessingView
          source={source}
          onDone={(r) => {
            setCut(r);
            setStep("preview");
          }}
          onCancel={() => setStep("camera")}
        />
      )}

      {step === "preview" && source && cut && (
        <PreviewStep
          source={source}
          result={cut}
          onBack={() => setStep("camera")}
          onRetry={() => {
            setCut(null);
            setStep("processing");
          }}
          onRetake={() => setStep("camera")}
          onNext={() => setStep("form")}
        />
      )}

      {step === "form" && cut && (
        <FormStep
          cutout={cut.blob}
          values={form}
          onChange={setForm}
          onBack={() => setStep("preview")}
          onNext={() => setStep("location")}
        />
      )}

      {step === "location" && cut && (
        <LocationStep
          name={form.name.trim()}
          cutout={cut.blob}
          saving={saving}
          saveError={saveError}
          onBack={() => setStep("form")}
          onSave={save}
        />
      )}

      {step !== "camera" && (
        <button class="flow-close" onClick={requestClose} aria-label="放棄新增" data-testid="flow-close" disabled={saving}>
          ✕
        </button>
      )}

      {askLeave && (
        <ConfirmDialog
          title="放棄這次新增？"
          body="目前的照片與輸入的資料不會被儲存。"
          confirmLabel="放棄"
          cancelLabel="繼續編輯"
          danger
          onCancel={() => setAskLeave(false)}
          onConfirm={() => {
            setAskLeave(false);
            onClose();
          }}
        />
      )}
    </div>
  );
}

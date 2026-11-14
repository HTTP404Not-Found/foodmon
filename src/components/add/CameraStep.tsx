import { useEffect, useRef, useState } from "preact/hooks";
import { toast } from "../../ui";
import { IconCamera, IconClose, IconImage } from "../icons";

type CamState = "starting" | "live" | "denied" | "unavailable" | "insecure";

interface Props {
  onCapture(blob: Blob): void;
  onClose(): void;
}

const MESSAGES: Record<Exclude<CamState, "starting" | "live">, string> = {
  denied: "相機權限被拒絕。請到瀏覽器／系統設定允許本網站使用相機，或改用下方的相簿 / 系統相機。",
  unavailable: "無法開啟相機（裝置沒有相機或被其他程式佔用）。可改用下方的相簿 / 系統相機。",
  insecure: "目前不是 HTTPS 安全連線，瀏覽器不允許開啟相機。可改用下方的相簿 / 系統相機。",
};

export function CameraStep({ onCapture, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [state, setState] = useState<CamState>("starting");
  const [shutterBusy, setShutterBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!globalThis.isSecureContext) return setState("insecure");
      if (!navigator.mediaDevices?.getUserMedia) return setState("unavailable");
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1920 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const v = videoRef.current;
        if (v) {
          v.srcObject = stream;
          await v.play().catch(() => {});
        }
        setState("live");
      } catch (e) {
        const name = (e as { name?: string })?.name;
        setState(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable");
      }
    })();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  function shoot() {
    const v = videoRef.current;
    if (!v || !v.videoWidth || shutterBusy) return;
    setShutterBusy(true);
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0);
    c.toBlob(
      (b) => {
        setShutterBusy(false);
        if (b) onCapture(b);
        else toast("拍照失敗，請再試一次", "error");
      },
      "image/jpeg",
      0.92,
    );
  }

  function onFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ""; // 允許連續選同一張
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast("請選擇圖片檔", "error");
      return;
    }
    onCapture(file);
  }

  const live = state === "live";
  return (
    <section class="screen camera-screen" data-testid="step-camera">
      <video ref={videoRef} class={`camera-video ${live ? "" : "hidden"}`} playsInline muted autoplay />

      <div class="camera-top">
        <div class={`status-chip ${live ? "ok" : ""}`} data-testid="camera-status">
          {state === "starting" && "正在開啟相機…"}
          {live && "對準食物，點快門拍照"}
          {!live && state !== "starting" && "無法使用即時相機"}
        </div>
      </div>

      {!live && state !== "starting" && (
        <div class="camera-fallback" data-testid="camera-fallback">
          <p>{MESSAGES[state as keyof typeof MESSAGES]}</p>
          <label class="btn primary block">
            <IconImage width={20} height={20} /> 從相簿選擇
            <input type="file" accept="image/*" hidden onChange={onFile} data-testid="file-gallery" />
          </label>
          <label class="btn ghost-light block">
            <IconCamera width={20} height={20} /> 使用系統相機拍照
            <input
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={onFile}
              data-testid="file-capture"
            />
          </label>
        </div>
      )}

      <div class="camera-bottom">
        <button class="cam-side" onClick={onClose} aria-label="關閉" data-testid="camera-close">
          <IconClose width={24} height={24} />
        </button>
        <button
          class={`shutter ${live ? "" : "disabled"}`}
          onClick={shoot}
          disabled={!live || shutterBusy}
          aria-label="拍照"
          data-testid="shutter"
        />
        {live ? (
          <label class="cam-side" aria-label="從相簿選擇">
            <IconImage width={24} height={24} />
            <input type="file" accept="image/*" hidden onChange={onFile} data-testid="file-gallery" />
          </label>
        ) : (
          <span class="cam-side placeholder" />
        )}
      </div>
    </section>
  );
}

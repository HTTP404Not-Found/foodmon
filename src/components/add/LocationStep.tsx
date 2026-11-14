import L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { classifyAccuracy, locate, type GeoError } from "../../geo";
import { getState } from "../../store";
import type { FoodLocation } from "../../types";
import { formatCoord } from "../../ui";
import { Banner } from "../common";
import { IconBack, IconLocate } from "../icons";
import { WORLD_VIEW, createMap, disposeMap, pinIcon } from "../leafletKit";

interface Props {
  name: string;
  cutout: Blob;
  saving: boolean;
  saveError: string;
  onBack(): void;
  onSave(loc: FoodLocation): void;
}

type Status = "locating" | "done" | "error";

const LEVEL_TEXT = { good: "良好", fair: "普通", poor: "不足" } as const;

export function LocationStep({ name, cutout, saving, saveError, onBack, onSave }: Props) {
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const userPlaced = useRef(false);
  const firstFit = useRef(true);

  const [pos, setPos] = useState<FoodLocation | null>(null);
  const [status, setStatus] = useState<Status>("locating");
  const [err, setErr] = useState<GeoError | null>(null);
  const [liveAcc, setLiveAcc] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);

  const url = useMemo(() => URL.createObjectURL(cutout), [cutout]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  // 建立地圖（一次）
  useEffect(() => {
    const last = getState().foods[0];
    const center: [number, number] = last ? [last.location.lat, last.location.lng] : WORLD_VIEW.center;
    const map = createMap(elRef.current!, center, last ? 15 : WORLD_VIEW.zoom);
    mapRef.current = map;
    map.on("click", (e: L.LeafletMouseEvent) => place(e.latlng.lat, e.latlng.lng));
    return () => {
      stopRef.current?.();
      disposeMap(map);
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 圖釘 / 精度圈跟著位置更新
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pos) return;
    const ll: L.LatLngExpression = [pos.lat, pos.lng];
    if (!markerRef.current) {
      const m = L.marker(ll, { icon: pinIcon(name, url), draggable: true, keyboard: true, title: name }).addTo(map);
      m.on("dragend", () => {
        const p = m.getLatLng();
        place(p.lat, p.lng);
      });
      markerRef.current = m;
    } else {
      markerRef.current.setLatLng(ll);
    }
    if (pos.source === "gps" && pos.accuracy != null) {
      if (!circleRef.current) {
        circleRef.current = L.circle(ll, {
          radius: pos.accuracy,
          color: "#1A6079",
          weight: 1,
          fillColor: "#1A6079",
          fillOpacity: 0.12,
          interactive: false,
        }).addTo(map);
      } else {
        circleRef.current.setLatLng(ll).setRadius(pos.accuracy);
      }
    } else if (circleRef.current) {
      circleRef.current.remove();
      circleRef.current = null;
    }
    if (firstFit.current) {
      firstFit.current = false;
      map.setView(ll, 17);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos]);

  // 手動選點：停止自動定位，之後以手動位置為準
  function place(lat: number, lng: number) {
    userPlaced.current = true;
    stopRef.current?.();
    stopRef.current = null;
    setStatus("done");
    setErr(null);
    setPos({ lat, lng, accuracy: null, source: "manual", at: Date.now() });
  }

  // 自動定位（進入此步驟、或按「重新定位」時執行）
  useEffect(() => {
    userPlaced.current = false;
    setStatus("locating");
    setErr(null);
    setLiveAcc(null);
    stopRef.current = locate(
      {
        onFix: (fix, final) => {
          if (userPlaced.current) return;
          setLiveAcc(fix.accuracy);
          setPos({ lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, source: "gps", at: fix.at });
          if (final) setStatus("done");
        },
        onError: (e) => {
          if (userPlaced.current) return;
          setErr(e);
          setStatus("error");
        },
      },
      { maxMs: 12000, goodEnoughM: 30 },
    );
    return () => {
      stopRef.current?.();
      stopRef.current = null;
    };
  }, [attempt]);

  const level = pos?.source === "gps" ? classifyAccuracy(pos.accuracy) : null;
  const canRetry = err ? err.kind !== "insecure" && err.kind !== "unsupported" : true;

  return (
    <section class="screen step-screen loc-screen" data-testid="step-location">
      <header class="topbar">
        <button class="round-btn" onClick={onBack} aria-label="返回" disabled={saving}>
          <IconBack />
        </button>
        <h1>放在哪裡？</h1>
        <span class="steps">4/5</span>
      </header>

      <div class="loc-map" ref={elRef} data-testid="loc-map" />

      <div class="loc-panel">
        {status === "locating" && (
          <div class="loc-status" data-testid="loc-locating">
            <span class="spinner" aria-hidden="true" />
            <div>
              <strong>定位中…</strong>
              <small>{liveAcc != null ? `目前精度約 ±${Math.round(liveAcc)} 公尺` : "正在取得你的位置"}</small>
            </div>
            <button class="btn link" onClick={() => place(mapRef.current!.getCenter().lat, mapRef.current!.getCenter().lng)} data-testid="loc-manual-btn">
              改手動選點
            </button>
          </div>
        )}

        {status === "error" && err && (
          <div data-testid="loc-error" data-kind={err.kind}>
            <Banner kind="error">{err.message}</Banner>
            <p class="hint">點地圖任一處，或拖曳圖釘，就能手動指定位置。</p>
            {canRetry && (
              <button class="btn ghost" onClick={() => setAttempt((n) => n + 1)} data-testid="loc-retry">
                <IconLocate width={18} height={18} /> 重新定位
              </button>
            )}
          </div>
        )}

        {status === "done" && pos && pos.source === "gps" && (
          <div data-testid="loc-ready" data-level={level}>
            <div class="loc-status">
              <IconLocate width={22} height={22} />
              <div>
                <strong>已取得目前位置</strong>
                <small data-testid="loc-accuracy">
                  精度約 ±{Math.round(pos.accuracy ?? 0)} 公尺（{LEVEL_TEXT[level!]}）・{formatCoord(pos.lat, pos.lng)}
                </small>
              </div>
            </div>
            {level === "poor" && (
              <Banner kind="warn" testid="loc-poor">
                定位精度不足（誤差超過 150 公尺），位置可能不準。建議到空曠處按「重新定位」，或拖曳圖釘修正。
              </Banner>
            )}
            <button class="btn ghost" onClick={() => setAttempt((n) => n + 1)} data-testid="loc-retry">
              <IconLocate width={18} height={18} /> 重新定位
            </button>
          </div>
        )}

        {status === "done" && pos && pos.source === "manual" && (
          <div data-testid="loc-manual">
            <div class="loc-status">
              <IconLocate width={22} height={22} />
              <div>
                <strong>手動選點</strong>
                <small>{formatCoord(pos.lat, pos.lng)}・可再點地圖或拖曳圖釘調整</small>
              </div>
            </div>
            <button class="btn ghost" onClick={() => setAttempt((n) => n + 1)} data-testid="loc-retry">
              <IconLocate width={18} height={18} /> 改用目前位置
            </button>
          </div>
        )}

        {saveError && (
          <Banner kind="error" testid="save-error">
            {saveError}
          </Banner>
        )}

        <button
          class="btn primary block"
          disabled={!pos || saving}
          onClick={() => pos && onSave(pos)}
          data-testid="save-btn"
        >
          {saving ? "儲存中…" : level === "poor" ? "精度不足，仍要儲存" : "儲存到圖鑑"}
        </button>
      </div>
    </section>
  );
}

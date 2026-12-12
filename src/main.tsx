import "leaflet/dist/leaflet.css";
import { render } from "preact";
import { App } from "./App";
import { startRewardsSync } from "./rewards/sync";
import { initSocial } from "./social/store";
import { initStore } from "./store";
import "./styles.css";

startRewardsSync();
// 交友資料在收藏載入後才啟動（示範朋友要放在「最近一筆收藏」附近）；它失敗不影響收藏
initStore().finally(() => initSocial());
render(<App />, document.getElementById("app")!);

// Service Worker 只在正式建置啟用；它只快取同源檔案（見 public/sw.js）。
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

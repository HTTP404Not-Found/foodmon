import "leaflet/dist/leaflet.css";
import { render } from "preact";
import { App } from "./App";
import { startRewardsSync } from "./rewards/sync";
import { initStore } from "./store";
import "./styles.css";

startRewardsSync();
initStore();
render(<App />, document.getElementById("app")!);

// Service Worker 只在正式建置啟用；它只快取同源檔案（見 public/sw.js）。
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import basicSsl from "@vitejs/plugin-basic-ssl";

// 區網開發用：自簽憑證的 HTTPS，讓手機可以用 https://<電腦IP>:5173 測試相機與定位。
// 手機瀏覽器會出現憑證警告，需手動信任；是否仍能使用相機/定位依瀏覽器而異（見 README「待驗證」）。
export default defineConfig({
  base: "./",
  plugins: [preact(), basicSsl()],
  server: { port: 5173, https: {} as never },
});

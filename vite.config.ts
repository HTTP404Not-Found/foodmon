import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

// base: './' 讓 dist 可以放在任何網址底下（例如 GitHub Pages 的子路徑）。
export default defineConfig({
  base: "./",
  plugins: [preact()],
  build: { target: "es2022", sourcemap: false },
  server: { port: 5173 },
  preview: { port: 4173 },
});

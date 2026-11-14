// 冒煙測試：確認正式版在真實 Chrome 內能走到「去背預覽」，並印出 console 錯誤。
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://localhost:4173/";
const IMG = process.argv[2];

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  permissions: ["geolocation", "camera"],
  geolocation: { latitude: 25.033, longitude: 121.5654, accuracy: 20 },
});
await ctx.route("https://tile.openstreetmap.org/**", (r) =>
  r.fulfill({ status: 200, contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") }),
);
const page = await ctx.newPage();
page.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log("[console." + m.type() + "]", m.text().slice(0, 300)));
page.on("pageerror", (e) => console.log("[pageerror]", e.message));
page.on("requestfailed", (r) => console.log("[requestfailed]", r.url().slice(0, 120), r.failure()?.errorText));

await page.goto(BASE);
await page.waitForSelector('[data-testid="screen-map"]');
console.log("map ok; empty state:", await page.isVisible('[data-testid="empty-state"]'));
await page.click('[data-testid="fab"]');
await page.waitForSelector('[data-testid="step-camera"]');
await page.waitForTimeout(1500);
console.log("camera status:", await page.textContent('[data-testid="camera-status"]'));
await page.setInputFiles('[data-testid="file-gallery"]', IMG);
await page.waitForSelector('[data-testid="step-processing"]');
const t0 = Date.now();
const winner = await Promise.race([
  page.waitForSelector('[data-testid="step-preview"]', { timeout: 240000 }).then(() => "preview"),
  page.waitForSelector('[data-testid="processing-error"]', { timeout: 240000 }).then(() => "error"),
]);
console.log("result:", winner, "in", ((Date.now() - t0) / 1000).toFixed(1), "s");
if (winner === "error") console.log(await page.textContent('[data-testid="processing-error"]'));
await page.screenshot({ path: "e2e/.tmp/smoke-" + winner + ".png" });
await browser.close();

import { defineConfig, devices } from "@playwright/test";

// 公開版で案内を通す確かめ（tests/prod-tour）。公開版にデモのデータが増えるので、まとめて流すのはリーダーだけ。
// 使い方：npx playwright test -c playwright.prod-tour.config.ts
const BASE = process.env.PROD_BASE ?? "https://branchat.lolipop-now.app";
const phone = (w: number, h: number) => ({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });

export default defineConfig({
  testDir: "./tests/prod-tour",
  timeout: 240_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: BASE, locale: "ja-JP", trace: "retain-on-failure" },
  projects: [
    { name: "chromium-360-文字大", use: { ...devices["Pixel 7"], ...phone(360, 740) } },
    { name: "chromium-412", use: { ...devices["Pixel 7"], ...phone(412, 860) } },
    { name: "chromium-1280", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 720 } } },
    { name: "webkit-375-見本", use: { ...devices["iPhone 13"], ...phone(375, 667) } },
    { name: "webkit-390", use: { ...devices["iPhone 13"], ...phone(390, 844) } },
    { name: "webkit-430-文字大", use: { ...devices["iPhone 13"], ...phone(430, 932) } },
    { name: "webkit-1280", use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 720 } } },
  ],
});

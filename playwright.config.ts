import { defineConfig, devices } from "@playwright/test";
import { config as loadEnv } from "dotenv";

// シードと同じ .env.local を読む（SEED_PASSWORD をそこに書いた場合もずれないように）
loadEnv({ path: ".env.local", quiet: true });

// 2人分のブラウザでリアルタイムを確かめる E2E。
// 先に：supabase start → supabase db reset → npm run seed（.env.local に接続先）
// `npm run test:e2e` は本番と同じ組み立て（next build → next start）で動かす。
// 開発サーバー（next dev）で動かすと、ビルドの直後に画面の読み込み直しが繰り返され、
// 画面の JavaScript が動かないまま時間切れになることがあった（記録では 120 秒で約 12,000 回の通信）。
const PORT = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    locale: "ja-JP",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // 組み立て済み（npm run test:e2e が先に next build する）のものを起動する
    command: `npx next start -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}/api/ai/health`,
    reuseExistingServer: true,
    timeout: 180_000,
  },
});

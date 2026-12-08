// 減らす変更（Q4 の A・B・C）の画面の確かめ。組み立て済みのサーバー（3300 番）とローカルの Supabase（Docker）で
import { chromium } from "playwright";

const BASE = "http://127.0.0.1:3300";
const browser = await chromium.launch();
const page = await (await browser.newContext({ locale: "ja-JP" })).newPage();
page.setDefaultTimeout(30_000);
const out = {};

await page.goto(BASE + "/login");
await page.getByLabel("メールアドレス").fill("alice@example.com");
await page.getByLabel("パスワード", { exact: true }).fill(process.env.SEED_PASSWORD || "seed-password-local-only");
await page.locator("form").getByRole("button", { name: "ログイン", exact: true }).click();
await page.waitForURL("**/projects");
await page.getByRole("link", { name: "シード：新サービスの立ち上げ" }).first().click();
await page.waitForURL(/\/projects\/[0-9a-f-]+$/);
const projectUrl = page.url();
await page.waitForTimeout(2000);
const main = page.locator("main:visible").first();
out["放置の日数を変える欄が無い"] = (await main.getByText("日数を変える").count()) === 0;
out["議事録を取り込むボタンが無い"] = (await main.getByText("議事録を取り込む").count()) === 0;
out["新しい話し合いがある"] = (await main.getByRole("button", { name: /新しい話し合い/ }).count()) > 0;

await main.getByRole("button", { name: /新しい話し合い/ }).first().click();
out["議事録を貼る欄がある"] = (await page.getByText(/議事録を貼る/).count()) > 0;

await page.goto(projectUrl + "/import");
await page.waitForTimeout(2000);
out["古い議事録の URL はプロジェクト画面へ"] = page.url().replace(/\/$/, "") === projectUrl;

await page.goto(projectUrl);
await page.getByRole("link", { name: /リリース日の相談/ }).first().click();
await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
await page.waitForTimeout(2000);
out["話し合いの画面に「決まったことの下書きを作る」が 1 つ"] = await page.getByRole("button", { name: /決まったことの下書きを作る/ }).count();
await page.goto(page.url() + "/merge");
await page.waitForTimeout(2000);
out["反映のお願いの画面の「AI で下書き」が無い"] = (await page.getByText(/AI で下書き/).count()) === 0;

console.log(JSON.stringify(out, null, 1));
await browser.close();

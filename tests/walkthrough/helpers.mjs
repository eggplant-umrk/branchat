// 確かめ役の手作業用ヘルパー（第1周）
import { chromium } from "playwright";
export const BASE = "http://localhost:3200";
export const SHOT = "docs/product/screenshots/cycle1/";
export const PASSWORD = process.env.SEED_PASSWORD || "seed-password-local-only";

export async function open(email = "alice@example.com") {
  const browser = await chromium.launch();
  const context = await browser.newContext({ locale: "ja-JP", viewport: { width: 1400, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  await page.goto(BASE + "/login");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード", { exact: true }).fill(PASSWORD);
  await page.locator("form").getByRole("button", { name: "ログイン", exact: true }).click();
  await page.waitForURL("**/projects");
  return { browser, context, page };
}
export async function shot(page, name, full = true) {
  await page.waitForTimeout(500);
  await page.screenshot({ path: SHOT + name + ".png", fullPage: full });
}
export async function text(page) {
  return (await page.locator("main").innerText()).slice(0, 4000);
}

// 第2周の確かめ役のヘルパー（helpers.mjs の open を使い、保存先だけ cycle2 にする）
import { open as open1, BASE } from "./helpers.mjs";
export { BASE };
export const SHOT2 = "docs/product/screenshots/cycle2/";
export async function open(email = "alice@example.com") {
  const r = await open1(email);
  r.page.on("dialog", (d) => { console.log("[確認ダイアログ]", d.message()); d.accept(); });
  return r;
}
export async function shot(page, name, full = true) {
  await page.waitForTimeout(600);
  await page.screenshot({ path: SHOT2 + name + ".png", fullPage: full });
}
export const main = (page) => page.locator("main:visible").first();
export async function text(page, n = 5000) {
  // ブランチ画面には <main> が無いので、そのときは body を読む
  const m = page.locator("main:visible");
  const loc = (await m.count()) ? m.first() : page.locator("body");
  return (await loc.innerText()).slice(0, n);
}
/** プロジェクト画面を開いて「前回から」の欄が読み終わるまで待つ */
export async function openProject(page, url) {
  await page.goto(url);
  await main(page).getByRole("heading", { name: "main" }).waitFor();
  await main(page).getByText(/前回（|はじめて開きました|読み込めません/).first().waitFor();
  await page.waitForTimeout(2000);
}
/** マージ依頼をレビューに出す（ボタン名が変わった：旧「open にする」） */
export async function submitForReview(page) {
  await main(page).getByRole("button", { name: /レビューに出す|open にする/ }).first().click();
  await page.waitForTimeout(1500);
}
export const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

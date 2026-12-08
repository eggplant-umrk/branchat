// 第3周の確かめ役のヘルパー（c2-helpers.mjs を使い、保存先だけ cycle3 にする）
import { open, main, text, openProject, submitForReview, ymd, BASE } from "./c2-helpers.mjs";
export { open, main, text, openProject, submitForReview, ymd, BASE };
export const SHOT3 = "docs/product/screenshots/cycle3/";
export async function shot(page, name, full = false) {
  await page.waitForTimeout(700);
  await page.screenshot({ path: SHOT3 + name + ".png", fullPage: full });
}
export async function shotEl(loc, name) {
  await loc.page().waitForTimeout(500);
  await loc.screenshot({ path: SHOT3 + name + ".png" });
}
export const waitingSec = (page) => main(page).locator("section[aria-labelledby=waiting-heading]");
export const changesSec = (page) => page.locator("section[aria-labelledby=changes-since-heading]:visible");

/** alice でプロジェクトを作り bob を足す。URL を返す */
export async function createProject(page, prefix) {
  const name = prefix + "-" + Date.now().toString().slice(-5);
  await page.getByRole("textbox").first().fill(name);
  await page.getByRole("button", { name: "作成" }).click();
  await main(page).getByRole("heading", { name: "main" }).waitFor();
  const url = page.url();
  await main(page).getByPlaceholder(/メール/).or(main(page).locator("input[type=email]")).first().fill("bob@example.com");
  await main(page).getByRole("button", { name: "追加", exact: true }).click();
  await main(page).getByText(/Bob/).first().waitFor();
  return { name, url };
}

/** 「項目を追加」で main 項目を足す。id を返す */
export async function addItem(page, { title, kind, ball, review, due }) {
  await main(page).getByRole("button", { name: "項目を追加" }).click();
  if (kind) await main(page).getByLabel("種類").selectOption({ label: kind });
  await main(page).getByLabel("タイトル").fill(title);
  if (ball) {
    const bsel = main(page).getByLabel(/番の人/);
    const bopts = await bsel.locator("option").allInnerTexts();
    await bsel.selectOption({ label: bopts.find((o) => o.includes(ball)) });
  }
  if (review) await main(page).getByLabel(/見直し日/).fill(review);
  if (due) await main(page).getByLabel(/期限/).fill(due);
  await main(page).getByRole("button", { name: "追加する" }).click();
  const link = main(page).getByRole("link", { name: title }).first();
  await link.waitFor();
  return (await link.getAttribute("href")).split("/").pop();
}

/** ブランチを作って 1 発言する。ブランチの URL を返す */
export async function newBranch(page, projectUrl, title, msg) {
  await openProject(page, projectUrl);
  await main(page).getByRole("button", { name: "新しいブランチ" }).click();
  await main(page).getByLabel("ブランチのタイトル").fill(title);
  await main(page).getByRole("button", { name: "ブランチを作る" }).click();
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
  const url = page.url();
  if (msg) await say(page, msg);
  return url;
}
export async function say(page, msg) {
  const before = await page.locator("[data-testid=message-item]:visible").count();
  await page.locator("[data-testid=message-input]:visible").fill(msg);
  await page.locator("[data-testid=message-send]:visible").click();
  await page.locator("[data-testid=message-item]:visible").nth(before).waitFor();
}
/** 今いるブランチでマージ依頼を作り、fill で 1 項目を足して、レビューに出す */
export async function makeMr(page, fill) {
  await page.getByRole("link", { name: "マージ依頼" }).filter({ visible: true }).first().click();
  await main(page).getByRole("button", { name: "マージ依頼を作る" }).click();
  await main(page).getByRole("button", { name: "項目を足す" }).first().click();
  await fill();
  await main(page).getByRole("button", { name: "項目を足す" }).last().click();
  await page.waitForTimeout(1500);
  await submitForReview(page);
  return page.url();
}
export const one = (s) => s.replace(/\n+/g, " / ");

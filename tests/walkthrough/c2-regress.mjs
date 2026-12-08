// 第2周：第1周の U1・U3・U4 が壊れていないかを短く確かめる
import { execFileSync } from "node:child_process";
import { open, shot, text, main, openProject, submitForReview } from "./c2-helpers.mjs";

const { browser, page } = await open("alice@example.com");
const name = "持ち主の個人開発 C2再確認-" + Date.now().toString().slice(-5);
await page.getByRole("textbox").first().fill(name);
await page.getByRole("button", { name: "作成" }).click();
await main(page).getByRole("heading", { name: "main" }).waitFor();
const projectUrl = page.url();
console.log("PROJECT", projectUrl);

async function newBranch(title, msg) {
  await openProject(page, projectUrl);
  await main(page).getByRole("button", { name: "新しいブランチ" }).click();
  await main(page).getByLabel("ブランチのタイトル").fill(title);
  await main(page).getByRole("button", { name: "ブランチを作る" }).click();
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
  const id = page.url().split("/").pop();
  await page.locator("[data-testid=message-input]:visible").fill(msg);
  await page.locator("[data-testid=message-send]:visible").click();
  await page.locator("[data-testid=message-item]:visible").first().waitFor();
  return id;
}

// ---- U1 ----
await main(page).getByRole("button", { name: "項目を追加" }).click();
await main(page).getByLabel("タイトル").fill("データベースは SQLite を使う");
await main(page).getByLabel("本文").fill("個人開発なので手軽さを優先する。");
await main(page).getByRole("button", { name: "追加する" }).click();
await main(page).getByRole("link", { name: "データベースは SQLite を使う" }).waitFor();
await newBranch("X：DB の見直し", "決定：データベースは Postgres（Supabase）にする。");
await page.getByRole("link", { name: "マージ依頼" }).filter({ visible: true }).first().click();
await main(page).getByRole("button", { name: "マージ依頼を作る" }).click();
await main(page).getByRole("button", { name: "項目を足す" }).first().click();
await main(page).getByLabel("操作").selectOption({ label: "変更" });
await main(page).getByLabel("対象の main 項目").selectOption({ index: 1 });
await main(page).getByLabel(/^タイトル/).fill("データベースは Postgres（Supabase）を使う");
await main(page).getByLabel(/^本文/).fill("同時書き込みでロックするため SQLite から変更。");
await main(page).getByRole("button", { name: "項目を足す" }).last().click();
await page.waitForTimeout(1500);
await submitForReview(page);
await main(page).getByRole("button", { name: "マージ", exact: true }).click();
await main(page).getByText(/main に反映しました/).waitFor();
await openProject(page, projectUrl);
console.log("--- U1 main ---\n" + (await text(page, 1500)));
await main(page).getByRole("link", { name: /データベースは Postgres/ }).first().click();
await page.waitForURL(/\/items\//);
await page.waitForTimeout(2500);
console.log("--- U1 項目 ---\n" + (await text(page, 1500)));
await shot(page, "U1-01-項目を開くと前の中身とマージが見える", false);

// ---- U3 ----
const oldId = await newBranch("担当5：通知まわりの相談", "通知はメールとアプリ内のどちらを先に作る？");
const newId = await newBranch("担当2：検索の速さ", "検索が 3 秒かかる。索引を足していい？");
execFileSync("node", ["tests/walkthrough/shift-time.mjs", oldId, "8"], { stdio: "inherit" });
execFileSync("node", ["tests/walkthrough/shift-time.mjs", newId, "1"], { stdio: "inherit" });
await openProject(page, projectUrl);
const bp = main(page).locator("section[aria-labelledby=branches-heading]");
console.log("--- U3 ブランチ一覧 ---\n" + (await bp.innerText()));
await bp.screenshot({ path: "docs/product/screenshots/cycle2/U3-01-8日のほうだけ放置.png" });

// ---- U4（API キーなし） ----
await main(page).getByRole("link", { name: "議事録を取り込む" }).or(main(page).getByRole("button", { name: "議事録を取り込む" })).first().click();
await page.getByText("会議の議事録を取り込む").waitFor();
await main(page).getByLabel(/ブランチのタイトル/).fill("ハッカソンの振り返り（11/27）");
await main(page).getByLabel(/^議事録/).fill(
`ハッカソン振り返り 2026-11-27
決まったこと
- 決定：認証は Supabase Auth のメールとパスワードにする。
- 決定：デモの前日 18 時でコードを凍結する。
やること
- 行動：デモの台本を作る（担当はまだ決めていない）。`);
await main(page).getByRole("button", { name: "取り込む" }).click();
await page.getByRole("link", { name: "ブランチを開く" }).or(page.getByRole("button", { name: "ブランチを開く" })).first().waitFor();
const ai = main(page).getByRole("button", { name: /AI で/ });
if (await ai.count()) { await ai.first().click(); await page.waitForTimeout(6000); }
console.log("--- U4 取り込み後 ---\n" + (await text(page, 1500)));
await shot(page, "U4-01-取り込み後とAIの理由", false);
await page.getByRole("link", { name: "ブランチを開く" }).or(page.getByRole("button", { name: "ブランチを開く" })).first().click();
await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
await page.locator("[data-testid=message-item]:visible").first().waitFor();
await page.waitForTimeout(1000);
const btns = await page.getByRole("button").filter({ visible: true }).allInnerTexts();
console.log("U4 ブランチ画面のボタン", btns);
await page.getByRole("link", { name: "マージ依頼" }).filter({ visible: true }).first().click();
await main(page).getByRole("button", { name: "マージ依頼を作る" }).click();
const draft = main(page).getByRole("button", { name: /AI で下書き/ });
if (await draft.count()) { await draft.click(); await page.waitForTimeout(6000); }
console.log("--- U4 マージ依頼で AI ---\n" + (await text(page, 1200)));
await shot(page, "U4-02-マージ依頼のAIで下書き", false);
// 前回からの欄に、議事録のブランチ・放置のブランチがどう出るか
await openProject(page, projectUrl);
console.log("--- 最後に開いた ---\n" + (await text(page, 800)));
await browser.close();

// U4：振り返りを議事録として取り込み、AI の下書きを出す（API キーなし）
import { open, shot } from "./helpers.mjs";
const { browser, page } = await open();
page.on("dialog", (d) => d.accept());
const name = "持ち主の個人開発 U4-" + Date.now().toString().slice(-5);
await page.getByRole("textbox").first().fill(name);
await page.getByRole("button", { name: "作成" }).click();
await page.getByRole("heading", { name: "main" }).waitFor();
const projectUrl = page.url();
console.log("PROJECT", projectUrl);

await page.getByRole("link", { name: "議事録を取り込む" }).or(page.getByRole("button", { name: "議事録を取り込む" })).first().click();
await page.getByText("会議の議事録を取り込む").waitFor();
await page.getByLabel(/ブランチのタイトル/).fill("ハッカソンの振り返り（11/27）");
await page.getByLabel(/会議の日付/).fill("2026-11-27").catch(() => {});
await page.getByLabel(/^議事録/).fill(
`ハッカソン振り返り 2026-11-27
参加：持ち主、担当1〜4（AI）

決まったこと
- 決定：認証は Supabase Auth のメールとパスワードにする。
- 決定：デモの前日 18 時でコードを凍結する。

やること
- 行動：デモの台本を作る（担当はまだ決めていない）。

感想
- 担当どうしの相談が親元に集中して待ちが出た。`);
await shot(page, "U4-01-議事録を貼り付けた");
await page.getByRole("button", { name: "取り込む" }).click();
await page.getByRole("link", { name: "ブランチを開く" }).or(page.getByRole("button", { name: "ブランチを開く" })).first().waitFor();
await shot(page, "U4-02-取り込み完了");
// 取り込み完了の画面にだけ「AI で論点と候補を出す」がある
await page.getByRole("button", { name: /AI で論点と候補を出す/ }).click();
await page.waitForTimeout(5000);
console.log("--- 取り込み画面で AI 後 ---\n" + await page.locator("body").innerText());
await shot(page, "U4-03-AIで論点を出すと理由が出る");
await page.getByRole("link", { name: "ブランチを開く" }).or(page.getByRole("button", { name: "ブランチを開く" })).first().click();
await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
await page.getByTestId("message-item").first().waitFor();
await page.waitForTimeout(1000);
console.log(await page.locator("body").innerText());
await shot(page, "U4-04-議事録のブランチにはAIボタンが無い");
const ai = page.getByRole("button", { name: /AI で論点と候補を出す/ });
if (await ai.count()) {
  await ai.click();
  await page.waitForTimeout(5000);
  console.log("--- AI 後 ---\n" + await page.locator("body").innerText());
  await shot(page, "U4-04b-未使用");
} else console.log("AI ボタンがブランチ画面に無い");
// マージ依頼の「AI で下書き」
await page.getByRole("link", { name: "マージ依頼" }).first().click();
await page.getByRole("button", { name: "マージ依頼を作る" }).click();
await page.getByRole("button", { name: "AI で下書き" }).click();
await page.waitForTimeout(5000);
console.log("--- マージ依頼 AI 後 ---\n" + await page.locator("body").innerText());
await shot(page, "U4-05-マージ依頼のAIで下書きも理由が出る");
// プロジェクト画面で議事録由来と分かるか
await page.goto(projectUrl);
await page.getByRole("heading", { name: "ブランチ" }).waitFor();
await page.waitForTimeout(1500);
await page.locator("section[aria-labelledby=branches-heading]").screenshot({ path: "docs/product/screenshots/cycle1/U4-06-一覧で議事録由来と分かるか.png" });
console.log("--- 一覧 ---\n" + await page.locator("section[aria-labelledby=branches-heading]").innerText());
await browser.close();

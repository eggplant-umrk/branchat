// U5（まだ無い機能）：前回見たあとに更新 1・マージ 1 を起こしてから開き、「前回から」が出るかを見る
import { open, shot } from "./helpers.mjs";
const { browser, page } = await open();
page.on("dialog", (d) => d.accept());
const name = "持ち主の個人開発 U5-" + Date.now().toString().slice(-5);
await page.getByRole("textbox").first().fill(name);
await page.getByRole("button", { name: "作成" }).click();
await page.getByRole("heading", { name: "main" }).waitFor();
const projectUrl = page.url();
await page.getByRole("button", { name: "項目を追加" }).click();
await page.getByLabel("タイトル").fill("リリースは 12 月 1 日");
await page.getByRole("button", { name: "追加する" }).click();
await page.getByRole("link", { name: "リリースは 12 月 1 日" }).waitFor();
await page.waitForTimeout(1000);
await shot(page, "U5-01-前回見た時点の画面");
// 「夜のあいだ」に担当（Bob）が動いたことにする：Bob をメンバーに足す
await page.getByPlaceholder(/メール/).or(page.locator("input[type=email]")).first().fill("bob@example.com");
await page.getByRole("button", { name: "追加", exact: true }).click();
await page.getByText(/Bob/).first().waitFor();
await browser.close();

const b = await open("bob@example.com");
b.page.on("dialog", (d) => d.accept());
await b.page.goto(projectUrl);
await b.page.getByRole("button", { name: "新しいブランチ" }).click();
await b.page.getByLabel("ブランチのタイトル").fill("担当：リリース日の見直し");
await b.page.getByRole("button", { name: "ブランチを作る" }).click();
await b.page.waitForURL(/\/branches\/[0-9a-f-]+$/);
await b.page.getByTestId("message-input").fill("テストが間に合わないので 12 月 8 日にずらしたい。");
await b.page.getByTestId("message-send").click();
await b.page.getByTestId("message-item").first().waitFor();
await b.page.getByRole("link", { name: "マージ依頼" }).first().click();
await b.page.getByRole("button", { name: "マージ依頼を作る" }).click();
await b.page.getByRole("button", { name: "項目を足す" }).first().click();
await b.page.getByLabel("操作").selectOption({ label: "変更" });
await b.page.getByLabel("対象の main 項目").selectOption({ index: 1 });
await b.page.getByLabel(/^タイトル/).fill("リリースは 12 月 8 日");
await b.page.getByRole("button", { name: "項目を足す" }).last().click();
await b.page.waitForTimeout(1500);
await b.page.getByRole("button", { name: "open にする" }).click();
await b.page.waitForTimeout(1500);
console.log("--- Bob のマージ依頼 ---\n" + await b.page.locator("body").innerText());
await b.browser.close();

// 朝：Alice（持ち主）が開く。マージ待ちが 1 件ある状態
const a = await open();
a.page.on("dialog", (d) => d.accept());
await a.page.goto(projectUrl);
await a.page.getByRole("heading", { name: "main" }).waitFor();
await a.page.waitForTimeout(1500);
console.log("--- 朝（マージ前） ---\n" + await a.page.locator("body").innerText());
await shot(a.page, "U5-02-朝に開いた（マージ待ち1件）");
// マージする
await a.page.getByRole("link", { name: "担当：リリース日の見直し" }).click();
await a.page.getByRole("link", { name: "マージ依頼" }).first().click();
await a.page.getByRole("button", { name: "マージ", exact: true }).click();
await a.page.getByText(/main に反映しました/).waitFor();
// 別の項目を直接更新（main の画面に直接の編集はあるか）
await a.page.goto(projectUrl);
await a.page.getByRole("heading", { name: "main" }).waitFor();
await a.page.waitForTimeout(1500);
for (const q of ["前回", "から変わった", "新着", "更新", "変わった"]) {
  console.log("探す", q, await a.page.getByText(new RegExp(q)).count());
}
await shot(a.page, "U5-03-前回からの変化は出ない");
await a.page.goto("http://localhost:3200/projects");
await a.page.waitForTimeout(1500);
await shot(a.page, "U5-04-プロジェクト一覧にも変化の印は無い");
await a.browser.close();

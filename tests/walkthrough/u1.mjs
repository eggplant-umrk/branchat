// U1：決定を持つブランチ X でマージ依頼を作り、「変更」で既存の main 項目を書き換えてマージする
import { open, shot } from "./helpers.mjs";
const { browser, page } = await open();
page.on("dialog", (d) => { console.log("確認ダイアログ:", d.message()); d.accept(); });

const name = "持ち主の個人開発 U1-" + Date.now().toString().slice(-5);
await page.getByRole("textbox").first().fill(name);
await page.getByRole("button", { name: "作成" }).click();
await page.getByRole("heading", { name: "main" }).waitFor();
const projectUrl = page.url();
console.log("PROJECT", projectUrl);

// main に既存の決定を 1 つ置く
await page.getByRole("button", { name: "項目を追加" }).click();
await page.getByLabel("タイトル").fill("データベースは SQLite を使う");
await page.getByLabel("本文").fill("個人開発なので手軽さを優先する。");
await page.getByRole("button", { name: "追加する" }).click();
await page.getByRole("link", { name: "データベースは SQLite を使う" }).waitFor();
await shot(page, "U1-01-mainに古い決定がある");

// ブランチ X を新しいブランチとして切る
await page.getByRole("button", { name: "新しいブランチ" }).click();
await page.getByLabel("ブランチのタイトル").fill("X：DB の見直し（担当3の報告から）");
await page.getByRole("button", { name: "ブランチを作る" }).click();
await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
await page.getByTestId("message-input").fill("担当3 の報告：同時書き込みで SQLite がロックする。Postgres に変えたい。");
await page.getByTestId("message-send").click();
await page.getByTestId("message-input").fill("決定：データベースは Postgres（Supabase）にする。");
await page.getByTestId("message-input").press("Enter");
await page.getByTestId("message-item").nth(1).waitFor();
await shot(page, "U1-02-ブランチXで決めた");

// マージ依頼
await page.getByRole("link", { name: "マージ依頼" }).first().click();
await page.getByRole("button", { name: "マージ依頼を作る" }).click();
await page.getByRole("button", { name: "項目を足す" }).first().click();
await page.getByLabel("操作").selectOption({ label: "変更" });
await page.getByLabel("対象の main 項目").selectOption({ index: 1 });
await page.getByLabel(/^タイトル/).fill("データベースは Postgres（Supabase）を使う");
await page.getByLabel(/^本文/).fill("同時書き込みでロックするため SQLite から変更。");
await shot(page, "U1-03-マージ依頼で変更を書く");
await page.getByRole("button", { name: "項目を足す" }).last().click();
await page.waitForTimeout(1500);
await page.getByRole("button", { name: "open にする" }).click();
await page.waitForTimeout(1500);
await page.getByRole("button", { name: "マージ", exact: true }).click();
await page.waitForTimeout(3000);
console.log(await page.locator("body").innerText());


// main の一覧
await page.goto(projectUrl);
await page.getByRole("heading", { name: "main" }).waitFor();
await page.waitForTimeout(1500);
console.log("---- main ----\n" + await page.locator("body").innerText());
await shot(page, "U1-04-mainが新しい中身になった");

// 項目を開く
await page.getByRole("link", { name: /データベースは/ }).first().click();
await page.waitForURL(/\/items\//);
await page.waitForTimeout(2500);
console.log("---- item ----\n" + await page.locator("body").innerText());
await shot(page, "U1-05-項目の変更履歴");
console.log("ITEM", page.url());
await browser.close();

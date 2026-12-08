// U2：保留事項 3 件（ボール：自分 2・他人 1、うち 1 件は見直し日が昨日）
import { open, shot } from "./helpers.mjs";
const { browser, page } = await open();
page.on("dialog", (d) => d.accept());
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const today = new Date();
const yesterday = new Date(Date.now() - 86400000);
const nextWeek = new Date(Date.now() + 7 * 86400000);

const name = "持ち主の個人開発 U2-" + Date.now().toString().slice(-5);
await page.getByRole("textbox").first().fill(name);
await page.getByRole("button", { name: "作成" }).click();
await page.getByRole("heading", { name: "main" }).waitFor();
const projectUrl = page.url();
console.log("PROJECT", projectUrl);

// bob をメンバーに
await page.getByPlaceholder(/メール/).or(page.locator("input[type=email]")).first().fill("bob@example.com");
await page.getByRole("button", { name: "追加", exact: true }).click();
await page.getByText(/Bob/).first().waitFor();

// まず main の「項目を追加」で保留事項を作れるか見る（ボール・見直し日の欄が無い）
await page.getByRole("button", { name: "項目を追加" }).click();
await page.getByLabel("種類").selectOption({ label: "保留事項" });
await page.getByLabel("タイトル").fill("（試し）ここでボールは決められる？");
await shot(page, "U2-01-項目を追加にはボールと見直し日の欄が無い");
await page.getByRole("button", { name: "やめる" }).click();

// ブランチを切ってマージ依頼で 3 件足す
await page.getByRole("button", { name: "新しいブランチ" }).click();
await page.getByLabel("ブランチのタイトル").fill("朝の棚卸し：保留を整理");
await page.getByRole("button", { name: "ブランチを作る" }).click();
await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
await page.getByTestId("message-input").fill("保留を 3 つ置いておく。2 つは自分が決める、1 つは Bob に返事待ち。");
await page.getByTestId("message-send").click();
await page.getByTestId("message-item").first().waitFor();
await page.getByRole("link", { name: "マージ依頼" }).first().click();
await page.getByRole("button", { name: "マージ依頼を作る" }).click();

const items = [
  { title: "料金プランを月額にするか買い切りにするか", ball: "Alice", review: ymd(yesterday) },
  { title: "ログを何日残すか", ball: "Alice", review: ymd(nextWeek) },
  { title: "ロゴの案を Bob から受け取る", ball: "Bob", review: ymd(nextWeek) },
];
for (const it of items) {
  await page.getByRole("button", { name: "項目を足す" }).first().click();
  await page.getByLabel("種類").selectOption({ label: "保留事項" });
  await page.getByLabel(/^タイトル/).fill(it.title);
  await page.getByLabel(/^番の人/).selectOption({ label: it.ball });
  await page.getByLabel(/^次に見直す日/).fill(it.review);
  await page.getByRole("button", { name: "項目を足す" }).last().click();
  await page.getByText(it.title).waitFor();
}
await shot(page, "U2-02-マージ依頼で保留を3件足す");
await page.getByRole("button", { name: "open にする" }).click();
await page.waitForTimeout(1500);
await page.getByRole("button", { name: "マージ", exact: true }).click();
await page.getByText(/main に反映しました/).waitFor();

await page.goto(projectUrl);
await page.getByRole("heading", { name: "main" }).waitFor();
await page.waitForTimeout(1500);
console.log(await page.locator("body").innerText());
await shot(page, "U2-03-プロジェクト画面の保留事項");
// 「自分がボール」で絞る手段を探す
for (const q of ["自分", "ボール", "絞", "フィルタ", "自分待ち"]) {
  const n = await page.getByRole("button", { name: new RegExp(q) }).count();
  const l = await page.getByRole("link", { name: new RegExp(q) }).count();
  console.log("探す", q, "button", n, "link", l);
}
// 見直し日を過ぎた行を拡大
await page.getByText("料金プランを月額にするか買い切りにするか").scrollIntoViewIfNeeded();
const sec = page.locator("div.rounded-lg").filter({ has: page.getByRole("heading", { name: /保留事項/ }) });
await sec.screenshot({ path: "docs/product/screenshots/cycle1/U2-04-見直し日超えは色で区別・ボールは見えない.png" });
// bob の側からも見る
const b = await open("bob@example.com");
await b.page.goto(projectUrl);
await b.page.getByRole("heading", { name: "main" }).waitFor();
await b.page.waitForTimeout(1500);
await shot(b.page, "U2-05-Bobから見たプロジェクト画面");
await b.browser.close();
await browser.close();

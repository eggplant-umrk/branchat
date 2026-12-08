// 第3周：メンバーが退会した
// seed の bob を消すとほかの確かめが動かなくなるので、画面の「新規登録」で作った担当（担当Z）を bob の代わりにして消す。
// 消すのは画面でできないので、ローカルの DB コンテナの psql で auth.users の行を消す。
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { open, main, text, openProject, shot, shotEl, changesSec, waitingSec, createProject, addItem, newBranch, say, makeMr, BASE, one } from "./c3-helpers.mjs";

const PASSWORD = process.env.SEED_PASSWORD || "seed-password-local-only";
const email = `c3-tantoz-${Date.now().toString().slice(-6)}@example.com`;
const psql = (sql) => execFileSync("docker", ["exec", "-i", "supabase_db_branchchat", "psql", "-U", "postgres", "-At", "-c", sql], { encoding: "utf8" }).trim();

// 1. 担当Z が画面で新規登録する
let browser = await chromium.launch();
let ctx = await browser.newContext({ locale: "ja-JP", viewport: { width: 1400, height: 1000 } });
let zp = await ctx.newPage();
zp.setDefaultTimeout(60_000);
zp.on("dialog", (d) => d.accept());
await zp.goto(BASE + "/login");
await zp.getByRole("button", { name: "新規登録" }).click();
await zp.getByLabel("表示名").fill("担当Z");
await zp.getByLabel("メールアドレス").fill(email);
await zp.getByLabel("パスワード", { exact: true }).fill(PASSWORD);
await zp.locator("form").getByRole("button").last().click();
await zp.waitForURL("**/projects");
console.log("担当Z を登録した");

// 2. alice がプロジェクトを作り、担当Z をメンバーに足し、保留の番を Z に
const a = await open("alice@example.com");
const { url: projectUrl } = await createProject(a.page, "持ち主の個人開発 C3退会");
await main(a.page).getByPlaceholder(/メール/).or(main(a.page).locator("input[type=email]")).first().fill(email);
await main(a.page).getByRole("button", { name: "追加", exact: true }).click();
await main(a.page).getByText("担当Z").first().waitFor();
const zItem = await addItem(a.page, { title: "通知の文面を Z から受け取る", kind: "保留事項", ball: "担当Z" });
await openProject(a.page, projectUrl);
await openProject(a.page, projectUrl);
console.log("PROJECT", projectUrl);

// 3. 担当Z が発言・マージ依頼・項目の追加・「さばく」をする
const branchUrl = await newBranch(zp, projectUrl, "担当Z：通知の相談", "メール通知は毎朝まとめて送る案。判断がほしい。");
await say(zp, "文面の下書きも貼っておく。");
const mrUrl = await makeMr(zp, async () => { await main(zp).getByLabel(/^タイトル/).fill("通知は毎朝 7 時にまとめて送る"); });
await openProject(zp, projectUrl);
const zAdded = await addItem(zp, { title: "通知の配信を止める手段", kind: "やること", due: "2026-12-10" });
await zp.goto(projectUrl + "/items/" + zItem);
await main(zp).getByText("さばく").first().waitFor();
await zp.waitForTimeout(1500);
const sel = main(zp).getByLabel("番を渡す");
const o = await sel.locator("option").allInnerTexts();
await sel.selectOption({ label: o.find((x) => x.includes("Alice")) });
await zp.waitForTimeout(2000);
await browser.close();

// 4. 担当Z の行を DB で消す
console.log("消す前", psql(`select id, email from auth.users where email = '${email}'`));
console.log("消した", psql(`delete from auth.users where email = '${email}' returning id`));

// 5. alice で見る（同じタブだと「前回」が覚えたままになるので、朝の別のブラウザで開く）
await a.browser.close();
const a2 = await open("alice@example.com");
const p = a2.page;
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
await p.goto(BASE + "/projects");
await p.waitForTimeout(2000);
await openProject(p, projectUrl);
console.log("--- プロジェクト画面 ---\n" + (await text(p, 4000)));
await shot(p, "D-01-退会のあとのプロジェクト画面", true);
await p.goto(branchUrl);
await p.locator("[data-testid=message-item]:visible").first().waitFor({ timeout: 30000 }).catch(() => {});
await p.waitForTimeout(2000);
console.log("--- ブランチ ---\n" + (await text(p, 1500)));
await shot(p, "D-02-退会した人の発言（ブランチ）");
await p.goto(mrUrl.replace(/\/merge.*$/, "") + "/merge");
await p.waitForTimeout(3000);
console.log("--- マージ依頼 ---\n" + (await text(p, 1500)));
await shot(p, "D-03-退会した人のマージ依頼", true);
// マージできるか
const mb = main(p).getByRole("button", { name: "マージ", exact: true });
if (await mb.count()) {
  await mb.click();
  await p.waitForTimeout(3000);
  console.log("マージの結果", one(await text(p, 600)));
}
for (const id of [zItem, zAdded]) {
  await p.goto(projectUrl + "/items/" + id);
  await p.waitForTimeout(3000);
  console.log("--- 項目 ---\n" + (await text(p, 1500)));
  if (id === zItem) await shot(p, "D-04-退会した人がさばいた項目の履歴", true);
}
console.log("画面のエラー", errors);
await a2.browser.close();

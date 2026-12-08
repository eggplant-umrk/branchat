// 第3周 H：前回から何がどう変わったか
import { open, main, text, openProject, shot, shotEl, changesSec, waitingSec, createProject, addItem, newBranch, say, makeMr, ymd, one } from "./c3-helpers.mjs";

const nextWeek = ymd(new Date(Date.now() + 7 * 86400000));

// ---- 前の晩：alice が main を置いて、一度開いて閉じる ----
let { browser, page } = await open("alice@example.com");
const { url: projectUrl } = await createProject(page, "持ち主の個人開発 C3H");
console.log("PROJECT", projectUrl);
await addItem(page, { title: "リリース作業", kind: "やること", due: "2026-12-01" });
await addItem(page, { title: "認証はメールとパスワード", kind: "決定事項" });
await addItem(page, { title: "ロゴの案を受け取る", kind: "保留事項", ball: "Bob", review: nextWeek });
const oldBranch = await newBranch(page, projectUrl, "担当1：検索の速さ", "検索が 3 秒かかる。索引を足していい？");
await openProject(page, projectUrl);
await openProject(page, projectUrl);
console.log("--- 寝る前（2 回目） ---\n" + (await text(page, 500)));
await shot(page, "H-01-寝る前に同じタブで2回目を開いた（はじめてのまま）");
await browser.close();

// ---- 夜：bob が動く ----
const b = await open("bob@example.com");
const bp = b.page;
// (1) 期限を 12/1 → 12/8 にするマージ依頼（あとで alice がマージ）
await newBranch(bp, projectUrl, "担当2：リリース日の見直し", "テストが間に合わない。リリース作業の期限を 12 月 8 日にずらしたい。");
const mr1 = await makeMr(bp, async () => {
  await main(bp).getByLabel("操作").selectOption({ label: "変更" });
  const opts = await main(bp).getByLabel("対象の main 項目").locator("option").allInnerTexts();
  await main(bp).getByLabel("対象の main 項目").selectOption({ label: opts.find((o) => o.includes("リリース作業")) });
  await main(bp).getByLabel(/^期限/).fill("2026-12-08");
});
console.log("MR1", mr1);
// (2) 決定を書き換えるマージ依頼（タイトルの変更、あとで alice がマージ）
await newBranch(bp, projectUrl, "担当3：認証の見直し", "パスキーも足したい。");
const mr2 = await makeMr(bp, async () => {
  await main(bp).getByLabel("操作").selectOption({ label: "変更" });
  const opts = await main(bp).getByLabel("対象の main 項目").locator("option").allInnerTexts();
  await main(bp).getByLabel("対象の main 項目").selectOption({ label: opts.find((o) => o.includes("認証")) });
  await main(bp).getByLabel(/^タイトル/).fill("認証はメールとパスワードとパスキー");
});
// (3) 新しい決定のマージ依頼（朝まで open のまま）
await newBranch(bp, projectUrl, "担当4：ログの保存先", "ログは S3 に 30 日残す案。決めてほしい。");
await makeMr(bp, async () => { await main(bp).getByLabel(/^タイトル/).fill("ログは S3 に 30 日残す"); });
// (4) 既存のブランチに発言
await bp.goto(oldBranch);
await bp.locator("[data-testid=message-item]:visible").first().waitFor();
await say(bp, "担当1：索引を足したら 0.3 秒になった。");
// (5) bob が「さばく」で番を alice に返し、見直し日を延ばす
await openProject(bp, projectUrl);
await main(bp).getByRole("link", { name: "ロゴの案を受け取る" }).first().click();
await bp.waitForURL(/\/items\//);
await main(bp).getByText("さばく").first().waitFor();
await bp.waitForTimeout(1500);
const sel = main(bp).getByLabel("番を渡す");
const o2 = await sel.locator("option").allInnerTexts();
await sel.selectOption({ label: o2.find((o) => o.includes("Alice")) });
await bp.waitForTimeout(2000);
await main(bp).getByRole("button", { name: "+3 日" }).click();
await bp.waitForTimeout(2000);
await b.browser.close();

// 夜中：alice がマージ依頼の画面だけを開いてマージ（プロジェクト画面は開かない）
({ browser, page } = await open("alice@example.com"));
for (const mr of [mr1, mr2]) {
  await page.goto(mr.replace(/\/merge.*$/, "") + "/merge");
  await main(page).getByRole("button", { name: "マージ", exact: true }).click();
  await main(page).getByText(/main に反映しました/).waitFor();
}
await browser.close();

// ---- 朝：alice が開く ----
({ browser, page } = await open("alice@example.com"));
await openProject(page, projectUrl);
const first = await changesSec(page).innerText();
console.log("--- 朝の前回から ---\n" + first);
await shot(page, "H-02-朝に開いた画面の上（前回から）");
await shotEl(changesSec(page), "H-03-前回からの欄の拡大");
const rows = [];
for (const l of await changesSec(page).getByRole("link").all())
  rows.push({ text: one(await l.innerText()), href: await l.getAttribute("href") });
console.log("行", JSON.stringify(rows, null, 1));
// 二重に出るブランチがないか（href の重複・ブランチ名の重複）
const titles = rows.map((r) => r.text);
for (const name of ["担当2", "担当3", "担当4", "担当1"]) console.log(name, "が出る行の数", titles.filter((t) => t.includes(name)).length);
// F5
await page.reload();
await main(page).getByRole("heading", { name: "main" }).waitFor();
await page.waitForTimeout(3000);
const afterF5 = await changesSec(page).innerText();
console.log("--- F5 のあと ---\n" + afterF5);
console.log("F5 で同じか", afterF5 === first);
await shot(page, "H-04-F5で開き直したあと");
// 行から飛んで戻る
if (rows.length) {
  await changesSec(page).getByRole("link").first().click();
  await page.waitForTimeout(2500);
  console.log("1 行目の飛び先", page.url(), one(await text(page, 400)));
  await page.goBack();
  await page.waitForTimeout(3000);
  console.log("--- 戻る ---\n" + one(await changesSec(page).innerText()));
}
// 自分待ち（ロゴが戻っているか）
console.log("--- 自分待ち ---\n" + (await waitingSec(page).innerText()));
// 「既読にする」のような操作があるか
console.log("ボタン", await changesSec(page).getByRole("button").allInnerTexts());
await browser.close();

// 新しいブラウザ（別の端末）で開くと？
({ browser, page } = await open("alice@example.com"));
await openProject(page, projectUrl);
console.log("--- 別のブラウザで開く ---\n" + (await text(page, 300)));
await shot(page, "H-05-朝のあと別のブラウザで開いた");
await browser.close();

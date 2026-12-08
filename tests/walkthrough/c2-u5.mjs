// 第2周 U5：朝 7 時、夜のあいだの変化を 10 分でつかむ
import { open, shot, text, main, openProject, submitForReview } from "./c2-helpers.mjs";

// ---- 前の晩：alice がプロジェクトを作り、main を置いて寝る ----
let { browser, page } = await open("alice@example.com");
const name = "持ち主の個人開発 C2U5-" + Date.now().toString().slice(-5);
await page.getByRole("textbox").first().fill(name);
await page.getByRole("button", { name: "作成" }).click();
await main(page).getByRole("heading", { name: "main" }).waitFor();
const projectUrl = page.url();
console.log("PROJECT", projectUrl);
await page.waitForTimeout(2000);
console.log("--- 作った直後 ---\n" + (await text(page, 600)));
for (const t of ["リリースは 12 月 1 日", "認証はメールとパスワード"]) {
  await main(page).getByRole("button", { name: "項目を追加" }).click();
  await main(page).getByLabel("タイトル").fill(t);
  await main(page).getByRole("button", { name: "追加する" }).click();
  await main(page).getByRole("link", { name: t }).waitFor();
}
await main(page).getByPlaceholder(/メール/).or(main(page).locator("input[type=email]")).first().fill("bob@example.com");
await main(page).getByRole("button", { name: "追加", exact: true }).click();
await main(page).getByText(/Bob/).first().waitFor();
// 既存のブランチを 1 本（夜に担当が発言する先）
await main(page).getByRole("button", { name: "新しいブランチ" }).click();
await main(page).getByLabel("ブランチのタイトル").fill("担当1：検索の速さ");
await main(page).getByRole("button", { name: "ブランチを作る" }).click();
await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
const oldBranchUrl = page.url();
await page.locator("[data-testid=message-input]:visible").fill("検索が 3 秒かかる。索引を足していい？");
await page.locator("[data-testid=message-send]:visible").click();
await page.locator("[data-testid=message-item]:visible").first().waitFor();
// 寝る前に一度見る（自分の変化が出る）→ もう一度開く（変わったことはありません）
await openProject(page, projectUrl);
console.log("--- 寝る前 1 回目 ---\n" + (await text(page, 1200)));
await openProject(page, projectUrl);
console.log("--- 寝る前 2 回目 ---\n" + (await text(page, 400)));
await shot(page, "U5-01-寝る前に開いた（変わったことはありません）", false);
await browser.close();

// ---- 夜：bob（担当）が動く ----
const b = await open("bob@example.com");
const bp = b.page;
async function bobMr(branchTitle, msg, fill) {
  await openProject(bp, projectUrl);
  await main(bp).getByRole("button", { name: "新しいブランチ" }).click();
  await main(bp).getByLabel("ブランチのタイトル").fill(branchTitle);
  await main(bp).getByRole("button", { name: "ブランチを作る" }).click();
  await bp.waitForURL(/\/branches\/[0-9a-f-]+$/);
  const url = bp.url();
  await bp.locator("[data-testid=message-input]:visible").fill(msg);
  await bp.locator("[data-testid=message-send]:visible").click();
  await bp.locator("[data-testid=message-item]:visible").first().waitFor();
  await bp.getByRole("link", { name: "マージ依頼" }).filter({ visible: true }).first().click();
  await main(bp).getByRole("button", { name: "マージ依頼を作る" }).click();
  await main(bp).getByRole("button", { name: "項目を足す" }).first().click();
  await fill();
  await main(bp).getByRole("button", { name: "項目を足す" }).last().click();
  await bp.waitForTimeout(1500);
  await submitForReview(bp);
  return url;
}
// (1) リリース日を変える依頼 → 夜中に alice がスマホでマージする想定
const mr1 = await bobMr("担当2：リリース日の見直し", "テストが間に合わないので 12 月 8 日にずらしたい。", async () => {
  await main(bp).getByLabel("操作").selectOption({ label: "変更" });
  const opts = await main(bp).getByLabel("対象の main 項目").locator("option").allInnerTexts();
  console.log("対象の選択肢", opts);
  await main(bp).getByLabel("対象の main 項目").selectOption({ label: opts.find((o) => o.includes("リリース")) });
  await main(bp).getByLabel(/^タイトル/).fill("リリースは 12 月 8 日");
});
// (2) 新しい決定の依頼 → open のまま朝まで
await bobMr("担当3：ログの保存先", "ログは S3 に 30 日残す案。決めてほしい。", async () => {
  await main(bp).getByLabel(/^タイトル/).fill("ログは S3 に 30 日残す");
});
// (3) 既存ブランチに発言
await bp.goto(oldBranchUrl);
await bp.locator("[data-testid=message-input]:visible").fill("担当1：索引を足したら 0.3 秒になった。マージ依頼はまだ。");
await bp.locator("[data-testid=message-send]:visible").click();
await bp.locator("[data-testid=message-item]:visible").nth(1).waitFor();
// (4) 発言だけの新しいブランチ
await openProject(bp, projectUrl);
await main(bp).getByRole("button", { name: "新しいブランチ" }).click();
await main(bp).getByLabel("ブランチのタイトル").fill("担当4：決済の相談");
await main(bp).getByRole("button", { name: "ブランチを作る" }).click();
await bp.waitForURL(/\/branches\/[0-9a-f-]+$/);
await bp.locator("[data-testid=message-input]:visible").fill("Stripe と Pay.jp のどちらにする？親元の判断がほしい。");
await bp.locator("[data-testid=message-send]:visible").click();
await bp.locator("[data-testid=message-item]:visible").first().waitFor();
await b.browser.close();

// 夜中：alice がマージ依頼の画面だけ開いてマージ（プロジェクト画面は開かない）
({ browser, page } = await open("alice@example.com"));
await page.goto(mr1 + "/merge");
await main(page).getByRole("button", { name: "マージ", exact: true }).click();
await main(page).getByText(/main に反映しました/).waitFor();
await browser.close();

// ---- 朝 7 時：alice が開く ----
({ browser, page } = await open("alice@example.com"));
const t0 = Date.now();
await page.waitForTimeout(1500);
console.log("--- 一覧 ---\n" + (await text(page, 800)));
await shot(page, "U5-02-朝のプロジェクト一覧", false);
await openProject(page, projectUrl);
console.log("--- 朝 ---\n" + (await text(page, 3000)));
await shot(page, "U5-03-朝に開いた画面の上（前回からと自分待ち）", false);
const panelSel = "section[aria-labelledby=changes-since-heading]:visible";
const rows = [];
if (await page.locator(panelSel).count()) {
  await page.locator(panelSel).screenshot({ path: "docs/product/screenshots/cycle2/U5-04-前回からの欄の拡大.png" });
  for (const l of await page.locator(panelSel).getByRole("link").all())
    rows.push({ text: (await l.innerText()).replace(/\n/g, " "), href: await l.getAttribute("href") });
  console.log("行", JSON.stringify(rows, null, 1));
  // 1 つ目の行をクリックして飛べるか（この時点でもう「前回」は今に書き換わっている）
  await page.locator(panelSel).getByRole("link").first().click();
  await page.waitForTimeout(3000);
  console.log("1 行目から飛んだ先", page.url(), "期待", rows[0].href);
  // 戻るボタンで戻ると欄はどうなるか
  await page.goBack();
  await page.waitForTimeout(3000);
  console.log("--- 戻るで戻った ---\n" + (await text(page, 600)));
  await shot(page, "U5-05-行から飛んで戻るボタンで戻った", false);
  // 項目の行へ（href で直接）
  for (const r of rows) {
    await page.goto(new URL(r.href, page.url()).toString());
    await page.waitForTimeout(2500);
    console.log("飛んだ先", r.text, "|", (await text(page, 160)).replace(/\n/g, " / "));
  }
}
console.log("経過秒", (Date.now() - t0) / 1000);
// もう一度開く
await openProject(page, projectUrl);
console.log("--- もう一度 ---\n" + (await text(page, 400)));
await shot(page, "U5-06-もう一度開くと変わったことはありません", false);
await browser.close();

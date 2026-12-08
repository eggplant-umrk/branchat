// 第2周 U2：自分の判断待ちを片付ける
import { execFileSync } from "node:child_process";
import { open, shot, text, main, openProject, submitForReview, ymd } from "./c2-helpers.mjs";

let { browser, page } = await open("alice@example.com");
const name = "持ち主の個人開発 C2U2-" + Date.now().toString().slice(-5);
await page.getByRole("textbox").first().fill(name);
await page.getByRole("button", { name: "作成" }).click();
await main(page).getByRole("heading", { name: "main" }).waitFor();
const projectUrl = page.url();
console.log("PROJECT", projectUrl);
await main(page).getByPlaceholder(/メール/).or(main(page).locator("input[type=email]")).first().fill("bob@example.com");
await main(page).getByRole("button", { name: "追加", exact: true }).click();
await main(page).getByText(/Bob/).first().waitFor();

const yesterday = new Date(Date.now() - 86400000);
const nextWeek = new Date(Date.now() + 7 * 86400000);
const items = [
  { title: "ログを何日残すか", ball: "Alice", review: ymd(nextWeek), days: 3 },
  { title: "料金プランを月額にするか買い切りにするか", ball: "Alice", review: ymd(yesterday), days: 1 },
  { title: "ロゴの案を Bob から受け取る", ball: "Bob", review: ymd(nextWeek), days: 5 },
];
const ids = {};
for (const [i, it] of items.entries()) {
  await main(page).getByRole("button", { name: "項目を追加" }).click();
  await main(page).getByLabel("種類").selectOption({ label: "保留事項" });
  await main(page).getByLabel("タイトル").fill(it.title);
  const bsel = main(page).getByLabel(/番の人/);
  const bopts = await bsel.locator("option").allInnerTexts();
  if (i === 0) console.log("番の人の選択肢（項目を追加）", bopts);
  await bsel.selectOption({ label: bopts.find((o) => o.includes(it.ball)) });
  await main(page).getByLabel(/見直し日/).fill(it.review);
  if (i === 0) await shot(page, "U2-01-項目を追加でボールと見直し日を入れる", false);
  await main(page).getByRole("button", { name: "追加する" }).click();
  const link = main(page).getByRole("link", { name: it.title }).first();
  await link.waitFor();
  ids[it.title] = (await link.getAttribute("href")).split("/").pop();
}
// 待たせ始めを古くする（画面では作れないので DB の時刻だけずらす）
for (const it of items) execFileSync("node", ["tests/walkthrough/c2-shift-item.mjs", ids[it.title], String(it.days)], { stdio: "inherit" });
await browser.close();

// bob がマージ依頼を出す（owner の自分待ちに出るか）
const b = await open("bob@example.com");
const bp = b.page;
await openProject(bp, projectUrl);
console.log("--- Bob の自分待ち ---\n" + (await main(bp).locator("section[aria-labelledby=waiting-heading]").innerText()));
await main(bp).locator("section[aria-labelledby=waiting-heading]").screenshot({ path: "docs/product/screenshots/cycle2/U2-05-Bobの自分待ち.png" });
await main(bp).getByRole("button", { name: "新しいブランチ" }).click();
await main(bp).getByLabel("ブランチのタイトル").fill("担当2：ロゴ案");
await main(bp).getByRole("button", { name: "ブランチを作る" }).click();
await bp.waitForURL(/\/branches\/[0-9a-f-]+$/);
await bp.locator("[data-testid=message-input]:visible").fill("ロゴ案を 2 つ作った。A にしたい。");
await bp.locator("[data-testid=message-send]:visible").click();
await bp.locator("[data-testid=message-item]:visible").first().waitFor();
await bp.getByRole("link", { name: "マージ依頼" }).filter({ visible: true }).first().click();
await main(bp).getByRole("button", { name: "マージ依頼を作る" }).click();
await main(bp).getByRole("button", { name: "項目を足す" }).first().click();
await main(bp).getByLabel(/^タイトル/).fill("ロゴは A 案");
await main(bp).getByRole("button", { name: "項目を足す" }).last().click();
await bp.waitForTimeout(1500);
await submitForReview(bp);
console.log("--- Bob のマージ依頼 ---\n" + (await text(bp, 500)));
await b.browser.close();

// alice（owner）が開く
({ browser, page } = await open("alice@example.com"));
await openProject(page, projectUrl);
const w = main(page).locator("section[aria-labelledby=waiting-heading]");
console.log("--- 自分待ち ---\n" + (await w.innerText()));
await shot(page, "U2-02-プロジェクト画面の自分待ち", false);
await w.screenshot({ path: "docs/product/screenshots/cycle2/U2-03-自分待ちの拡大.png" });
// 自分待ちの行のクリック先
const rowLinks = await w.getByRole("link").all();
for (const l of rowLinks) console.log("リンク", (await l.innerText()).replace(/\n/g, " "), await l.getAttribute("href"));
// 「決める」を押して、項目の画面で何ができるか
await w.getByRole("link", { name: /決める/ }).first().click();
await page.waitForURL(/\/items\//);
await page.waitForTimeout(2500);
console.log("--- 決めるを押した先 ---\n" + (await text(page, 1500)));
await shot(page, "U2-04-決めるを押した先の項目画面", false);
// 番を bob に渡すと自分待ちから消えるか
const sel = main(page).getByLabel(/番の人/);
if (await sel.count()) {
  const opts = await sel.locator("option").allInnerTexts();
  console.log("番の人の選択肢", opts);
  await sel.selectOption({ label: opts.find((o) => o.includes("Bob")) });
  await page.waitForTimeout(2000);
  await openProject(page, projectUrl);
  console.log("--- 番を渡したあと ---\n" + (await main(page).locator("section[aria-labelledby=waiting-heading]").innerText()));
} else console.log("項目画面に番の人を変える欄が無い");
// 前回からの欄に自分の操作が出るか（もう一度開く）
await openProject(page, projectUrl);
console.log("--- 再読込 ---\n" + (await text(page, 600)));
// main の保留事項の一覧で番の人が見えるか
console.log("--- 保留事項の欄 ---\n" + (await main(page).locator("div").filter({ has: page.getByRole("heading", { name: /保留事項/ }) }).last().innerText()));
await browser.close();

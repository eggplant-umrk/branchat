// 第3周 G：朝、自分待ちをさばく
import { open, main, text, openProject, shot, shotEl, waitingSec, createProject, addItem, ymd, one } from "./c3-helpers.mjs";

const yesterday = ymd(new Date(Date.now() - 86400000));
const nextWeek = ymd(new Date(Date.now() + 7 * 86400000));

// 準備：alice がプロジェクトを作って bob を足す
let { browser, page } = await open("alice@example.com");
const { url: projectUrl } = await createProject(page, "持ち主の個人開発 C3G");
console.log("PROJECT", projectUrl);
await browser.close();

// 夜：bob（担当）が保留を足して番を alice に
const b = await open("bob@example.com");
const bp = b.page;
await openProject(bp, projectUrl);
const items = [
  { title: "検索の索引を足してよいか", kind: "保留事項", ball: "Alice", review: nextWeek, act: "完了" },
  { title: "ロゴは A 案と B 案のどちらか", kind: "保留事項", ball: "Alice", review: nextWeek, act: "渡す" },
  { title: "料金プランを月額にするか", kind: "保留事項", ball: "Alice", review: yesterday, act: "延ばす" },
  { title: "決済は Stripe か Pay.jp か", kind: "保留事項", ball: "Alice", review: nextWeek, act: "ブランチ" },
];
const ids = {};
for (const it of items) {
  try { ids[it.title] = await addItem(bp, it); console.log("bob が足した", it.title, ids[it.title]); }
  catch (e) { console.log("bob が足せない", it.title, e.message.slice(0, 200)); }
}
await b.browser.close();

// 朝：alice が開く
({ browser, page } = await open("alice@example.com"));
await openProject(page, projectUrl);
console.log("--- 朝の画面 ---\n" + (await text(page, 2500)));
await shot(page, "G-01-朝に開いたプロジェクト画面（自分待ち 4 件）");
console.log("--- 自分待ち ---\n" + (await waitingSec(page).innerText()));

async function decide(title) {
  await openProject(page, projectUrl);
  const row = waitingSec(page).locator("li").filter({ hasText: title }).first();
  await row.getByRole("link", { name: /決める/ }).click();
  await page.waitForURL(/\/items\//);
  await main(page).getByText("さばく").first().waitFor();
  await page.waitForTimeout(1500);
}
async function afterBack(label) {
  await openProject(page, projectUrl);
  const w = await waitingSec(page).innerText();
  console.log(`--- ${label}のあとの自分待ち ---\n` + w);
  return w;
}
const result = {};

// 1. 完了にする
await decide(items[0].title);
console.log("--- 項目の画面 ---\n" + (await text(page, 1800)));
await shot(page, "G-02-決めるで飛んだ項目の画面（さばく欄）");
await main(page).getByRole("button", { name: "完了にする" }).click();
await page.waitForTimeout(2500);
console.log("完了後の知らせ", one(await text(page, 1200)));
let w = await afterBack("完了");
result.完了 = !w.includes(items[0].title);

// 2. 番を bob に渡す
await decide(items[1].title);
const sel = main(page).getByLabel("番を渡す");
const opts = await sel.locator("option").allInnerTexts();
console.log("番の人の選択肢", opts);
await sel.selectOption({ label: opts.find((o) => o.includes("Bob")) });
await page.waitForTimeout(2500);
console.log("渡した後", one(await text(page, 600)));
w = await afterBack("番を渡す");
result.渡す = !w.includes(items[1].title);

// 3. 見直し日を延ばす（昨日 → +1 週）
await decide(items[2].title);
console.log("延ばす前", one(await text(page, 900)));
await main(page).getByRole("button", { name: "+1 週" }).click();
await page.waitForTimeout(2500);
console.log("延ばした後", one(await text(page, 900)));
await shot(page, "G-03-見直し日を延ばした直後");
w = await afterBack("見直し日を延ばす");
result.延ばす = !w.includes(items[2].title);
result.延ばす_黄色 = w;

// 4. この項目でブランチを切る
await decide(items[3].title);
await main(page).getByRole("button", { name: "この項目でブランチを切る" }).click();
await page.waitForTimeout(800);
console.log("ブランチのフォーム", one(await text(page, 1500)));
await main(page).getByRole("button", { name: "ブランチを切る" }).click();
await page.waitForTimeout(3500);
console.log("ブランチを切ったあとの URL", page.url());
console.log("ブランチの画面", one(await text(page, 800)));
w = await afterBack("ブランチを切る");
result.ブランチ = !w.includes(items[3].title);
await shot(page, "G-04-さばいたあとのプロジェクト画面");
await shotEl(waitingSec(page), "G-05-さばいたあとの自分待ち");

// 履歴に「手での変更」が残るか
for (const it of items.slice(0, 3)) {
  await page.goto(projectUrl + "/items/" + ids[it.title]);
  await main(page).getByText("さばく").first().waitFor();
  await page.waitForTimeout(2000);
  const t = await text(page, 3000);
  console.log(`--- 履歴：${it.title} ---\n` + t.slice(t.indexOf("履歴") >= 0 ? t.indexOf("履歴") : 0));
  if (it.act === "渡す") await shot(page, "G-06-項目の履歴に手での変更", true);
}
// main の一覧で完了の項目はどう見えるか
await openProject(page, projectUrl);
console.log("--- main の一覧 ---\n" + (await text(page, 4000)));
// bob の自分待ちにロゴが出るか
await browser.close();
const b2 = await open("bob@example.com");
await openProject(b2.page, projectUrl);
console.log("--- Bob の自分待ち ---\n" + (await waitingSec(b2.page).innerText()));
await b2.browser.close();
console.log("RESULT", JSON.stringify(result, null, 1));

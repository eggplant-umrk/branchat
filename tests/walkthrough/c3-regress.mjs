// 第3周：第1・2周の U2（自分待ち）・U3（放置）が壊れていないか。U5 は c3-h.mjs で見た
import { execFileSync } from "node:child_process";
import { open, main, text, openProject, shot, shotEl, waitingSec, createProject, addItem, newBranch, ymd, one } from "./c3-helpers.mjs";

const yesterday = ymd(new Date(Date.now() - 86400000));
const nextWeek = ymd(new Date(Date.now() + 7 * 86400000));
let { browser, page } = await open("alice@example.com");
const { url: projectUrl } = await createProject(page, "持ち主の個人開発 C3回帰");
console.log("PROJECT", projectUrl);
// U2
const items = [
  { title: "ログを何日残すか", kind: "保留事項", ball: "Alice", review: nextWeek, days: 3 },
  { title: "料金プランを月額にするか買い切りにするか", kind: "保留事項", ball: "Alice", review: yesterday, days: 1 },
  { title: "ロゴの案を Bob から受け取る", kind: "保留事項", ball: "Bob", review: nextWeek, days: 5 },
];
const ids = {};
for (const it of items) ids[it.title] = await addItem(page, it);
for (const it of items) execFileSync("node", ["tests/walkthrough/c2-shift-item.mjs", ids[it.title], String(it.days)], { stdio: "inherit" });
// U3
const oldB = await newBranch(page, projectUrl, "担当5：通知まわりの相談", "通知はどうする？");
const newB = await newBranch(page, projectUrl, "担当6：画面の色", "色を決めたい。");
execFileSync("node", ["tests/walkthrough/shift-time.mjs", oldB.split("/").pop(), "8"], { stdio: "inherit" });
execFileSync("node", ["tests/walkthrough/shift-time.mjs", newB.split("/").pop(), "1"], { stdio: "inherit" });
await browser.close();

({ browser, page } = await open("alice@example.com"));
await openProject(page, projectUrl);
console.log("--- 自分待ち ---\n" + (await waitingSec(page).innerText()));
await shotEl(waitingSec(page), "R-01-U2の自分待ち（待たせている順と黄色）");
const t = await text(page, 6000);
console.log("--- ブランチの欄 ---\n" + t.slice(t.indexOf("ブランチ\n議事録")));
await shot(page, "R-02-U3の放置", true);
// 3 日待たせている保留の見直し日を延ばすと「待たせている」はどうなるか
await page.goto(projectUrl + "/items/" + ids["ログを何日残すか"]);
await main(page).getByText("さばく").first().waitFor();
await page.waitForTimeout(1500);
await main(page).getByRole("button", { name: "+3 日" }).click();
await page.waitForTimeout(2500);
await openProject(page, projectUrl);
console.log("--- 3 日の保留の見直し日を延ばしたあと ---\n" + (await waitingSec(page).innerText()));
await shotEl(waitingSec(page), "R-03-見直し日を延ばすと待たせた日数が0に戻る");
await browser.close();
// bob 側
const b = await open("bob@example.com");
await openProject(b.page, projectUrl);
console.log("--- Bob の自分待ち ---\n" + (await waitingSec(b.page).innerText()));
await b.browser.close();

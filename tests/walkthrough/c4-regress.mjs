// 第4周：前の周の場面（自分待ち・さばく・放置・前回から）が壊れていないかを短く
import { execFileSync } from "node:child_process";
import { open, main, text, openProject, createProject, addItem, newBranch, say, waitingSec, changesSec, ymd, one, shot4, shotEl4 } from "./c4-helpers.mjs";

const yesterday = ymd(new Date(Date.now() - 86400000));
const nextWeek = ymd(new Date(Date.now() + 7 * 86400000));
const result = {};
let { browser, page } = await open("alice@example.com");
const { url: projectUrl } = await createProject(page, "持ち主 C4回帰");
console.log("PROJECT", projectUrl);
const items = [
  { title: "ログを何日残すか", kind: "保留事項", ball: "Alice", review: nextWeek, days: 3 },
  { title: "料金プランを月額にするか", kind: "保留事項", ball: "Alice", review: yesterday, days: 1 },
  { title: "ロゴの案を Bob から受け取る", kind: "保留事項", ball: "Bob", review: nextWeek, days: 5 },
];
const ids = {};
for (const it of items) ids[it.title] = await addItem(page, it);
for (const it of items) execFileSync("node", ["tests/walkthrough/c2-shift-item.mjs", ids[it.title], String(it.days)], { stdio: "inherit" });
const oldB = await newBranch(page, projectUrl, "担当5：通知まわりの相談", "通知はどうする？");
const newB = await newBranch(page, projectUrl, "担当6：画面の色", "色を決めたい。");
execFileSync("node", ["tests/walkthrough/shift-time.mjs", oldB.split("/").pop(), "8"], { stdio: "inherit" });
execFileSync("node", ["tests/walkthrough/shift-time.mjs", newB.split("/").pop(), "1"], { stdio: "inherit" });
await openProject(page, projectUrl);
await browser.close();

// bob が夜に発言
const b = await open("bob@example.com");
await b.page.goto(newB);
await b.page.locator("[data-testid=message-item]:visible").first().waitFor();
await say(b.page, "担当6：青系の案を 3 つ作りました。");
await b.browser.close();

({ browser, page } = await open("alice@example.com"));
await openProject(page, projectUrl);
const w = await waitingSec(page).innerText();
console.log("--- 自分待ち ---\n" + w);
result.自分待ちは2件 = /自分待ち\s*2/.test(w) && !w.includes("ロゴ");
result.見直し日過ぎの印 = one(w);
await shotEl4(waitingSec(page), "R-01-自分待ち（2件・見直し日過ぎ）");
const c = await changesSec(page).innerText();
console.log("--- 前回から ---\n" + c);
result.前回から = one(c);
const t = await text(page, 8000);
const bl = t.slice(t.indexOf("ブランチ\n議事録"));
console.log("--- ブランチの欄 ---\n" + bl.slice(0, 900));
result.放置8日 = /担当5[\s\S]{0,200}放置/.test(bl) && !/担当6[\s\S]{0,80}放置/.test(bl.replace(/担当5[\s\S]*?担当6/, "担当6"));
await shot4(page, "R-02-前回から・自分待ち・放置", true);
// さばく：完了にすると自分待ちから消える
await waitingSec(page).locator("li").filter({ hasText: "ログを何日" }).first().getByRole("link", { name: /決める/ }).click();
await page.waitForURL(/\/items\//);
await main(page).getByText("さばく").first().waitFor();
await page.waitForTimeout(1500);
await main(page).getByRole("button", { name: "完了にする" }).click();
await page.waitForTimeout(2500);
await openProject(page, projectUrl);
const w2 = await waitingSec(page).innerText();
result.完了で消える = !w2.includes("ログを何日");
await shotEl4(waitingSec(page), "R-03-さばいたあとの自分待ち");
console.log("RESULT", JSON.stringify(result, null, 1));
await browser.close();

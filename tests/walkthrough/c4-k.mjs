// 第4周 K：翌朝、自分待ちの行に「ブランチあり」、前回からの行に「Bob が」が出るか
import { execFileSync } from "node:child_process";
import { open, main, text, openProject, createProject, addItem, say, newBranch, makeMr, waitingSec, changesSec, ymd, one, shot4, shotEl4 } from "./c4-helpers.mjs";

const nextWeek = ymd(new Date(Date.now() + 7 * 86400000));
const result = {};

// ---- 前の日：alice がプロジェクトと保留を置く ----
let { browser, page } = await open("alice@example.com");
const { url: projectUrl } = await createProject(page, "持ち主 C4K 翌朝");
console.log("PROJECT", projectUrl);
const idPay = await addItem(page, { title: "決済は Stripe か Pay.jp か", kind: "保留事項", ball: "Alice", review: nextWeek });
const idLog = await addItem(page, { title: "ログを何日残すか", kind: "保留事項", ball: "Alice", review: nextWeek });
const idLogo = await addItem(page, { title: "ロゴの案を受け取る", kind: "保留事項", ball: "Bob", review: nextWeek });
const idAuth = await addItem(page, { title: "認証はメールとパスワード", kind: "決定事項" });
await openProject(page, projectUrl);
console.log("--- 自分待ち（ブランチを切る前） ---\n" + (await waitingSec(page).innerText()));

// 自分待ちの「決める」→ 項目の画面 →「この項目でブランチを切る」
await waitingSec(page).locator("li").filter({ hasText: "決済は Stripe" }).first().getByRole("link", { name: /決める/ }).click();
await page.waitForURL(/\/items\//);
await main(page).getByText("さばく").first().waitFor();
await page.waitForTimeout(1500);
await main(page).getByRole("button", { name: "この項目でブランチを切る" }).click();
await page.waitForTimeout(800);
console.log("ブランチのフォーム", one(await text(page, 1200)));
await main(page).getByRole("button", { name: "ブランチを切る" }).click();
await page.waitForURL(/\/branches\/[0-9a-f-]+$/, { timeout: 30000 });
const branchUrl = page.url();
await page.locator("[data-testid=message-input]:visible").waitFor();
await say(page, "担当3へ：Stripe と Pay.jp の手数料と入金サイクルを比べて、明日の朝までに表にしてください。");
await shot4(page, "K-01-保留から切ったブランチで発言");
// 切った直後の自分待ち
await openProject(page, projectUrl);
const w0 = await waitingSec(page).innerText();
console.log("--- 切った直後の自分待ち ---\n" + w0);
await browser.close();

// 翌朝の想定：発言を 1 日前にずらす（画面では作れないので DB の時刻だけ）
execFileSync("node", ["tests/walkthrough/shift-time.mjs", branchUrl.split("/").pop(), "1"], { stdio: "inherit" });

// ---- 翌朝：alice が開く ----
({ browser, page } = await open("alice@example.com"));
await openProject(page, projectUrl);
const w1 = await waitingSec(page).innerText();
console.log("--- 翌朝の自分待ち ---\n" + w1);
await shot4(page, "K-02-翌朝に開いたプロジェクト画面");
await shotEl4(waitingSec(page), "K-03-自分待ちの行にブランチあり");
const payRow = waitingSec(page).locator("li").filter({ hasText: "決済は Stripe" }).first();
const rowText = await payRow.innerText();
result.ブランチありの文言 = one(rowText);
result.ブランチあり = /ブランチあり/.test(rowText) && /最後の発言/.test(rowText);
result.ログの行に印が無い = !/ブランチあり/.test(await waitingSec(page).locator("li").filter({ hasText: "ログを何日" }).first().innerText());
const links = [];
for (const l of await payRow.getByRole("link").all()) links.push({ t: one(await l.innerText()), href: await l.getAttribute("href") });
console.log("行のリンク", links);
const bLink = links.find((l) => l.href && l.href.includes("/branches/"));
result.ブランチへのリンク = !!bLink && branchUrl.endsWith(bLink.href);
if (bLink) {
  await payRow.getByRole("link").filter({ hasText: bLink.t }).first().click();
  await page.waitForURL(/\/branches\//);
  await page.locator("[data-testid=message-item]:visible").first().waitFor();
  await page.waitForTimeout(1000);
  result.飛び先 = page.url() === branchUrl;
  await shot4(page, "K-04-ブランチありから飛んだ先");
}
await browser.close();

// ---- 日中：bob が保留をさばき、決定を書き換えるマージ依頼を出してマージする ----
const b = await open("bob@example.com");
const bp = b.page;
await bp.goto(projectUrl + "/items/" + idLogo);
await main(bp).getByText("さばく").first().waitFor();
await bp.waitForTimeout(1500);
const sel = main(bp).getByLabel("番を渡す");
const o2 = await sel.locator("option").allInnerTexts();
await sel.selectOption({ label: o2.find((o) => o.includes("Alice")) });
await bp.waitForTimeout(2000);
await newBranch(bp, projectUrl, "担当2：認証の見直し", "パスキーも足したい。");
const mr = await makeMr(bp, async () => {
  await main(bp).getByLabel("操作").selectOption({ label: "変更" });
  const opts = await main(bp).getByLabel("対象の main 項目").locator("option").allInnerTexts();
  await main(bp).getByLabel("対象の main 項目").selectOption({ label: opts.find((o) => o.includes("認証")) });
  await main(bp).getByLabel(/^タイトル/).fill("認証はメールとパスワードとパスキー");
});
const mergeBtn = main(bp).getByRole("button", { name: "マージ", exact: true });
if (await mergeBtn.count()) {
  await mergeBtn.click();
  await main(bp).getByText(/main に反映しました/).waitFor({ timeout: 30000 }).catch(() => {});
  result.bobがマージ = "できた";
} else {
  result.bobがマージ = "ボタンが無い：" + one(await text(bp, 600));
}
console.log("bob のマージ後", one(await text(bp, 600)));
await b.browser.close();
if (result.bobがマージ !== "できた") {
  // メンバーはマージできないので、owner の alice がマージ（変えたのは bob の依頼）
  ({ browser, page } = await open("alice@example.com"));
  await page.goto(mr);
  await main(page).getByRole("button", { name: "マージ", exact: true }).click();
  await main(page).getByText(/main に反映しました/).waitFor();
  await browser.close();
}

// ---- 夕方：alice が開く ----
({ browser, page } = await open("alice@example.com"));
await openProject(page, projectUrl);
const c = await changesSec(page).innerText();
console.log("--- 前回から ---\n" + c);
await shotEl4(changesSec(page), "K-05-前回からの行にBobが");
await shot4(page, "K-06-夕方に開いたプロジェクト画面", true);
result.前回からにBobが = /Bob ?が/.test(c);
result.前回からの行 = c.split("\n").filter((l) => /が/.test(l)).slice(0, 8);
console.log("--- 自分待ち ---\n" + (await waitingSec(page).innerText()));
console.log("RESULT", JSON.stringify(result, null, 1));
await browser.close();

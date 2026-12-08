// U3：8 日発言の無いブランチと、昨日発言したブランチ
import { execFileSync } from "node:child_process";
import { open, shot } from "./helpers.mjs";
const { browser, page } = await open();
const name = "持ち主の個人開発 U3-" + Date.now().toString().slice(-5);
await page.getByRole("textbox").first().fill(name);
await page.getByRole("button", { name: "作成" }).click();
await page.getByRole("heading", { name: "main" }).waitFor();
const projectUrl = page.url();
console.log("PROJECT", projectUrl);
const ids = {};
for (const [key, title, msg] of [
  ["old", "担当5：通知まわりの相談", "通知はメールとアプリ内のどちらを先に作る？"],
  ["new", "担当2：検索の速さ", "検索が 3 秒かかる。索引を足していい？"],
]) {
  await page.goto(projectUrl);
  await page.getByRole("button", { name: "新しいブランチ" }).click();
  await page.getByLabel("ブランチのタイトル").fill(title);
  await page.getByRole("button", { name: "ブランチを作る" }).click();
  await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
  ids[key] = page.url().split("/").pop();
  await page.getByTestId("message-input").fill(msg);
  await page.getByTestId("message-send").click();
  await page.getByTestId("message-item").first().waitFor();
}
await page.goto(projectUrl);
await page.getByRole("heading", { name: "ブランチ" }).waitFor();
await page.waitForTimeout(1500);
await shot(page, "U3-01-ずらす前のブランチ一覧");
execFileSync("node", ["tests/walkthrough/shift-time.mjs", ids.old, "8"], { stdio: "inherit" });
execFileSync("node", ["tests/walkthrough/shift-time.mjs", ids.new, "1"], { stdio: "inherit" });
await page.reload();
await page.getByRole("heading", { name: "ブランチ" }).waitFor();
await page.waitForTimeout(1500);
console.log(await page.locator("body").innerText());
await shot(page, "U3-02-8日のほうだけ放置と出る");
const panel = page.locator("section[aria-labelledby=branches-heading]");
await panel.screenshot({ path: "docs/product/screenshots/cycle1/U3-03-ブランチ一覧の拡大.png" });
await page.goto(projectUrl + "/branches/" + ids.old);
await page.getByTestId("message-item").first().waitFor();
await page.waitForTimeout(1000);
console.log("--- 古いブランチ ---\n" + await page.locator("body").innerText());
await shot(page, "U3-04-放置ブランチを開いた");
await browser.close();

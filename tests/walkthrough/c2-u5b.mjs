// 第2周 U5 の続き：ブランチの行から飛べるか、もう一度開くと「変わったことはありません」になるか
// 使い方：node tests/walkthrough/c2-u5b.mjs <プロジェクトの URL>
import { open, shot, text, openProject } from "./c2-helpers.mjs";
const projectUrl = process.argv[2];
const { browser, page } = await open("alice@example.com");
for (const p of ["担当4：決済の相談", "担当1：検索の速さ"]) {
  // 「前回から」の欄はもう消えているはずなので、ブランチ一覧から同じ所へ
  await openProject(page, projectUrl);
  console.log("--- 開いた ---\n" + (await text(page, 300)));
  const l = page.locator("main:visible").getByRole("link", { name: p }).first();
  await l.click();
  await page.waitForURL(/\/branches\//);
  await page.waitForTimeout(2500);
  console.log("飛んだ先", p, "|", (await text(page, 400)).replace(/\n/g, " / "));
  if (p.startsWith("担当1")) await shot(page, "U5-07-新しい発言のあったブランチを開いた", false);
}
await openProject(page, projectUrl);
console.log("--- もう一度 ---\n" + (await text(page, 400)));
await shot(page, "U5-06-もう一度開くと変わったことはありません", false);
await browser.close();

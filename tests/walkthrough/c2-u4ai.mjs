// 第2周：議事録のブランチのマージ依頼で「AI で下書き」を押す（API キーなし）
// 使い方：node tests/walkthrough/c2-u4ai.mjs <プロジェクトの URL>
import { open, shot, text, main, openProject } from "./c2-helpers.mjs";
const { browser, page } = await open("alice@example.com");
await openProject(page, process.argv[2]);
await main(page).getByRole("link", { name: /ハッカソンの振り返り/ }).last().click();
await page.waitForURL(/\/branches\//);
await page.getByRole("link", { name: "マージ依頼" }).filter({ visible: true }).first().click();
const draft = main(page).getByRole("button", { name: /AI で下書き/ });
await draft.waitFor();
await draft.click();
await page.waitForTimeout(8000);
console.log(await text(page, 1200));
await shot(page, "U4-02-マージ依頼のAIで下書き", false);
await browser.close();

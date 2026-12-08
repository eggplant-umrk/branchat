// リーダーの目視用（第2周の組み込みが壊れていないか）：シードのプロジェクトを alice で 2 回開いて撮る
import { open } from "./helpers.mjs";

const { browser, page } = await open("alice@example.com");
await page.getByRole("link", { name: "シード：新サービスの立ち上げ" }).first().click();
await page.waitForURL(/\/projects\/[0-9a-f-]+$/);
await page.getByText("前回", { exact: false }).first().waitFor();
await page.waitForTimeout(1500);
await page.screenshot({ path: "docs/product/screenshots/cycle2-look-1.png", fullPage: false });
console.log((await page.locator("main:visible").first().innerText()).slice(0, 1200));
await page.reload();
await page.waitForTimeout(4000);
await page.screenshot({ path: "docs/product/screenshots/cycle2-look-2.png", fullPage: false });
console.log("---- 2 回目 ----");
console.log((await page.locator("main:visible").first().innerText()).slice(0, 600));
await browser.close();

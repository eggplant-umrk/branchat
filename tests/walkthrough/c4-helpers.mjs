// 第4周の確かめ役のヘルパー（c3-helpers.mjs を使い、保存先だけ cycle4 にする）
import { mkdirSync } from "node:fs";
export * from "./c3-helpers.mjs";
export const SHOT4 = "docs/product/screenshots/cycle4/";
mkdirSync(SHOT4, { recursive: true });
export async function shot4(page, name, full = false) {
  await page.waitForTimeout(700);
  await page.screenshot({ path: SHOT4 + name + ".png", fullPage: full });
}
export async function shotEl4(loc, name) {
  await loc.page().waitForTimeout(500);
  await loc.screenshot({ path: SHOT4 + name + ".png" });
}

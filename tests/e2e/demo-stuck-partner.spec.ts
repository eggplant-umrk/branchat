import { expect, test } from "@playwright/test";

// 12/8 のレビュー：2 人目（出す側）でログインしたまま、そのことをブラウザが覚えていないと、
// デモを作る呼び出しが demo_partner で断られ、「もう一度試す」を何度押しても入れなかった。
// 入り直して（新しい匿名のユーザーで）デモに入れること。AI は呼ばない。

const PROJECT_URL = /\/projects\/[0-9a-f-]+$/;

test("2 人目でログインしたまま、覚えている 2 人の組を失っても、別の場面のデモに入れる", async ({ page }) => {
  // 営業の場面：最初の視点は出す側（2 人目）
  await page.goto("/demo?scene=sales");
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  await expect(page.getByRole("button", { name: "アカウントのメニュー" })).toContainText("営業（あなた）", {
    timeout: 30_000,
  });

  // 覚えている 2 人の組だけを失う（ログインは 2 人目のまま）
  await page.evaluate(() => localStorage.removeItem("branchchat:demo-sessions"));

  await page.goto("/demo?scene=pta");
  await page.waitForURL(PROJECT_URL, { timeout: 60_000 });
  await expect(page.getByText("デモの用意に失敗しました")).toHaveCount(0);
  await expect(page.getByText("見本：").first()).toBeVisible({ timeout: 30_000 });
});

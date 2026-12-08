import { expect, test } from "@playwright/test";

// 12/5：問い合わせのページは Google フォームへのリンク。プライバシーポリシーの 8 の「問い合わせ」から行き止まりにならない。
// フォームは外のサイトなので開かない（リンクの行き先と、別のタブで開く形だけ見る）

const FORM = "https://docs.google.com/forms/d/e/1FAIpQLSctmI0t8mxcxZdC0aOI1Afz6WZmYoxvzGHsInG5I8crgrPevg/viewform";

test("プライバシーポリシーの 8 の「問い合わせ」→ 問い合わせのページ → フォームのリンクは別のタブで開く", async ({ page }) => {
  await page.goto("/privacy");
  const section8 = page.locator("section").filter({ hasText: "8. 見たい・直したい・消したいとき" });
  await section8.getByRole("link", { name: "問い合わせ", exact: true }).click();
  await page.waitForURL(/\/contact$/);
  await expect(page.getByText("問い合わせ先は準備中です")).toHaveCount(0);
  await expect(page.getByText("お問い合わせ（データの削除のご依頼、不具合のご報告、ご意見）は、")).toBeVisible();
  const link = page.getByTestId("contact-form-link");
  await expect(link).toHaveAttribute("href", FORM);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener/);
  // フォームのほかに連絡先（メールアドレス）を書かない
  expect(await page.locator("main, body").first().innerText()).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
});

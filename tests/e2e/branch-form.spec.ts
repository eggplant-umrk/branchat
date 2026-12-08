import { expect, test } from "@playwright/test";
import { enterDemoSkipped, keepPlainWords } from "./helpers/demo";

// 話し合いを作ったあとプロジェクトの画面へ戻ったとき、フォームが「作成中…」のまま残らない（第9周）。
// 画面は移ってもメモリに残る作りなので、戻ると前の状態が出る。作り終えたらフォームを閉じる。
for (const scene of ["dev", "sales"] as const) {
  test(`話し合いを作って戻ると、フォームは閉じていて「作成中…」が残らない（${scene}）`, async ({ page }) => {
    await keepPlainWords(page);
    const projectUrl = await enterDemoSkipped(page, scene);
    await page.getByRole("button", { name: "新しい話し合い" }).last().click();
    const form = page.locator('[data-tour="branch-form"]:visible');
    await form.getByRole("textbox").first().fill("フォームが残らないか確かめる話し合い");
    await form.getByRole("button", { name: "話し合いを始める" }).click();
    await page.waitForURL(/\/branches\/[0-9a-f-]+$/);
    await expect(page.getByTestId("message-input")).toBeVisible();
    // 画面の中のリンク（パンくず）で戻る：読み込み直しではなく、メモリに残った画面へ戻る
    await page.locator("header a").filter({ hasText: /見本：/ }).first().click();
    await page.waitForURL(projectUrl);
    await expect(page.getByRole("heading", { name: "話し合い", exact: true, level: 2 })).toBeVisible();
    await expect(page.locator('[data-tour="branch-form"]:visible')).toHaveCount(0);
    await expect(page.getByText("作成中…")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "新しい話し合い" }).last()).toBeEnabled();
    await expect(page.getByRole("link", { name: /フォームが残らないか確かめる話し合い/ }).first()).toBeVisible();
  });
}
